/** Turns a scene into textured quads. Shared by the WebGL viewer and by the flat canvas drawing used without WebGL. */
import {
	BLOCKS,
	FACE_NORMALS,
	textureLayers,
	textureUrl,
	type BlockLook,
	type Face,
	type Scene,
	type Skin,
	type Vec3,
	type Voxel
} from "./luv-ae-3d.ts";

export interface Quad {
	/** Bottom-left, bottom-right, top-right, top-left as seen from outside. */
	corners: [Vec3, Vec3, Vec3, Vec3];
	/** Texture window in blocks: u0, v0, u1, v1 with v pointing up. */
	uv: [number, number, number, number];
	face: Face;
	tex: string;
	tint?: string;
	part: string;
	/** Drawn cut out, so whatever is behind shows through. */
	open: boolean;
	fluid: boolean;
	lit: boolean;
	/** Decal order above its face; 0 is the face itself. */
	level: number;
}

export interface QuadOptions {
	/** Highlighted part. Everything else is marked unlit. */
	selected?: string;
	/** Hide blocks above this height. */
	maxY?: number;
}

const FACES = Object.keys(FACE_NORMALS) as Face[];
/** Horizontal and vertical texture axes of each face, with their direction. */
const AXES: Record<Face, { u: [number, 1 | -1]; v: [number, 1 | -1] }> = {
	front: { u: [0, 1], v: [1, 1] },
	back: { u: [0, -1], v: [1, 1] },
	left: { u: [2, 1], v: [1, 1] },
	right: { u: [2, -1], v: [1, 1] },
	top: { u: [0, 1], v: [2, -1] },
	bottom: { u: [0, 1], v: [2, 1] }
};

const lookOf = (voxel: Voxel): BlockLook | undefined => (voxel.block ? BLOCKS[voxel.block] : undefined);

type Corners = Quad["corners"];

function faceCorners(at: Vec3, size: Vec3, face: Face): Corners {
	const n = FACE_NORMALS[face];
	const { u, v } = AXES[face];
	const normal = n.findIndex(c => c !== 0);
	const corner = (su: 0 | 1, sv: 0 | 1): Vec3 => {
		const p: Vec3 = [...at];
		if (n[normal] > 0) p[normal] += size[normal];
		if ((u[1] > 0 ? su : 1 - su) === 1) p[u[0]] += size[u[0]];
		if ((v[1] > 0 ? sv : 1 - sv) === 1) p[v[0]] += size[v[0]];
		return p;
	};
	return [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
}

const windowOf = ({ px: [x0, y0, x1, y1] = [0, 0, 16, 16] }: Skin): Quad["uv"] => [x0 / 16, 1 - y1 / 16, x1 / 16, 1 - y0 / 16];

/** Turn a face so that the texture's right-hand side, or its top for upright skins, points along the box. */
function alongAxis(corners: Corners, axis: number, sign: number, upright = false): Corners {
	for (let turn = 0; turn < 4; turn++) {
		const next = corners[(turn + (upright ? 3 : 1)) % 4];
		if ((next[axis] - corners[turn][axis]) * sign > 0) return [0, 1, 2, 3].map(i => corners[(turn + i) % 4]) as Corners;
	}
	return corners;
}

/** Quads of one face of a directed box: plain windows on the ends, repeats along the sides. */
function skinFace(voxel: Voxel, size: Vec3, face: Face): Pick<Quad, "corners" | "uv" | "tex">[] {
	const skin = voxel.skin;
	if (!skin) return [];
	const direction = FACE_NORMALS[skin.toward];
	const axis = direction.findIndex(c => c !== 0);
	const sign = direction[axis];
	const facing = FACE_NORMALS[face][axis];
	if (facing) {
		const end = skin.end ?? skin.side;
		const look = facing === sign ? end : (skin.tail ?? end);
		return [{ corners: faceCorners(voxel.at, size, face), uv: windowOf(look), tex: look.tex }];
	}
	const { tex, tile, upright } = skin.side;
	const [u0, v0, u1, v1] = windowOf(skin.side);
	const start = voxel.at[axis];
	const length = size[axis];
	const piece = (from: number, to: number, uv: Quad["uv"], direction: number) => {
		const at: Vec3 = [...voxel.at];
		const part: Vec3 = [...size];
		at[axis] = from;
		part[axis] = to - from;
		return { corners: alongAxis(faceCorners(at, part, face), axis, direction, upright), uv, tex };
	};
	if (tile === "cell") {
		const pieces = [];
		for (let cell = Math.floor(start + 1e-6); cell < start + length - 1e-6; cell++) {
			const from = Math.max(start, cell);
			const to = Math.min(start + length, cell + 1);
			pieces.push(piece(from, to, [from - cell, v0, to - cell, v1], 1));
		}
		return pieces;
	}
	const count = tile ? Math.max(1, Math.round(length / tile)) : 1;
	return Array.from({ length: count }, (_, i) => piece(start + (length * i) / count, start + (length * (i + 1)) / count, [u0, v0, u1, v1], sign));
}

export function buildQuads(scene: Scene, { selected = "", maxY = Infinity }: QuadOptions = {}): Quad[] {
	const visible = scene.voxels.filter(v => v.at[1] < maxY);
	const isLit = (v: Voxel) => !selected || v.part === selected;
	const grid = new Map<string, Voxel>();
	for (const v of visible) if (!v.size && v.block) grid.set(v.at.join(), v);
	const quads: Quad[] = [];
	for (const voxel of visible) {
		const look = lookOf(voxel);
		const size = voxel.size ?? [1, 1, 1];
		const lit = isLit(voxel);
		const tint = voxel.tint ?? look?.tint;
		const open = Boolean(look?.open);
		const fluid = Boolean(look?.fluid);
		for (const face of FACES) {
			const n = FACE_NORMALS[face];
			if (!voxel.size) {
				const next = grid.get(voxel.at.map((c, i) => c + n[i]).join());
				if (next && isLit(next) === lit && (!lookOf(next)?.open || next.block === voxel.block)) continue;
			}
			const base = { face, part: voxel.part, lit };
			if (voxel.skin) {
				for (const quad of skinFace(voxel, size, face)) quads.push({ ...base, ...quad, tint, open, fluid, level: 0 });
				continue;
			}
			const corners = faceCorners(voxel.at, size, face);
			const vertical = face === "top" || face === "bottom";
			const tex = look ? ((vertical ? look.top : face === "front" ? look.front : undefined) ?? look.tex) : (voxel.tex ?? "metal");
			quads.push({ ...base, corners, uv: [0, 0, 1, 1], tex, tint, open, fluid, level: 0 });
			if (voxel.decal?.face === face) {
				for (const [i, decal] of voxel.decal.tex.entries())
					quads.push({ ...base, corners, uv: [0, 0, 1, 1], tex: decal, tint: voxel.decal.tint, open: true, fluid: false, level: i + 1 });
			}
		}
	}
	return quads;
}

/* ---------- Textures ---------- */

const images = new Map<string, Promise<HTMLImageElement>>();
const cache = new Map<string, Promise<HTMLCanvasElement>>();

function loadImage(name: string): Promise<HTMLImageElement> {
	let hit = images.get(name);
	if (!hit) {
		hit = new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => {
				images.delete(name);
				reject(new Error(`贴图加载失败：${name}`));
			};
			image.src = textureUrl(name);
		});
		images.set(name, hit);
	}
	return hit;
}

function sheet(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("2D canvas unavailable");
	ctx.imageSmoothingEnabled = false;
	return [canvas, ctx];
}

/** Stack the layers of a texture name on one canvas. */
async function compose(tex: string): Promise<HTMLCanvasElement> {
	const layers = textureLayers(tex);
	const loaded = await Promise.all(layers.map(layer => loadImage(layer.name)));
	const size = Math.max(...loaded.map(image => image.naturalWidth));
	const [canvas, ctx] = sheet(size);
	for (const [i, image] of loaded.entries()) {
		const { tint } = layers[i];
		if (!tint) {
			ctx.drawImage(image, 0, 0, size, size);
			continue;
		}
		const [tinted, brush] = sheet(size);
		brush.drawImage(image, 0, 0, size, size);
		brush.globalCompositeOperation = "source-in";
		brush.fillStyle = tint;
		brush.fillRect(0, 0, size, size);
		brush.globalCompositeOperation = "multiply";
		brush.drawImage(image, 0, 0, size, size);
		ctx.drawImage(tinted, 0, 0);
	}
	return canvas;
}

export function loadTexture(tex: string): Promise<HTMLCanvasElement> {
	let hit = cache.get(tex);
	if (!hit) {
		hit = compose(tex);
		hit.catch(() => cache.delete(tex));
		cache.set(tex, hit);
	}
	return hit;
}

export async function loadTextures(quads: Quad[]): Promise<Map<string, HTMLCanvasElement>> {
	const names = [...new Set(quads.map(q => q.tex))];
	return new Map(await Promise.all(names.map(async name => [name, await loadTexture(name)] as const)));
}

/* ---------- Flat isometric drawing ---------- */

const SHADE: Partial<Record<Face, number>> = { top: 0, front: 0.18, right: 0.38 };
const COS = Math.cos(Math.PI / 6);
const project = ([x, y, z]: Vec3): [number, number] => [(x - z) * COS, (x + z) * 0.5 - y];

/** Paint the scene on a 2D canvas from a fixed angle. Good enough to read a structure when WebGL is missing. */
export async function drawIsometric(canvas: HTMLCanvasElement, scene: Scene, options: QuadOptions = {}): Promise<void> {
	const quads = buildQuads(scene, options).filter(q => SHADE[q.face] !== undefined);
	const textures = await loadTextures(quads);
	const ctx = canvas.getContext("2d");
	if (!ctx || !quads.length) return;
	const ratio = Math.min(window.devicePixelRatio || 1, 2);
	const width = canvas.clientWidth || 300;
	const height = canvas.clientHeight || 200;
	canvas.width = Math.round(width * ratio);
	canvas.height = Math.round(height * ratio);
	const flat = quads.flatMap(q => q.corners.map(project));
	const xs = flat.map(p => p[0]);
	const ys = flat.map(p => p[1]);
	const min = [xs.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.min(a, b))];
	const max = [xs.reduce((a, b) => Math.max(a, b)), ys.reduce((a, b) => Math.max(a, b))];
	const pad = 8;
	const scale = Math.min((width - pad * 2) / (max[0] - min[0]), (height - pad * 2) / (max[1] - min[1]), 48) * ratio;
	const offset = [canvas.width / 2 - ((min[0] + max[0]) / 2) * scale, canvas.height / 2 - ((min[1] + max[1]) / 2) * scale];
	const depth = (q: Quad) => q.corners.reduce((sum, c) => sum + c[0] + c[1] + c[2], 0) / 4 + q.level * 0.001;
	quads.sort((a, b) => Number(a.lit) - Number(b.lit) || depth(a) - depth(b));
	ctx.imageSmoothingEnabled = false;
	for (const quad of quads) {
		const image = textures.get(quad.tex);
		if (!image) continue;
		const [bl, br, , tl] = quad.corners.map(project);
		const [u0, v0, u1, v1] = quad.uv;
		// Map one texture block onto the quad's edges, then tile it across the clipped quad.
		const ux = ((br[0] - bl[0]) / (u1 - u0)) * scale;
		const uy = ((br[1] - bl[1]) / (u1 - u0)) * scale;
		const vx = ((tl[0] - bl[0]) / (v1 - v0)) * scale;
		const vy = ((tl[1] - bl[1]) / (v1 - v0)) * scale;
		ctx.save();
		ctx.globalAlpha = quad.lit ? (quad.fluid ? 0.7 : 1) : 0.12;
		ctx.setTransform(ux, uy, -vx, -vy, offset[0] + bl[0] * scale - ux * u0 + vx * (1 - v0), offset[1] + bl[1] * scale - uy * u0 + vy * (1 - v0));
		ctx.beginPath();
		ctx.rect(u0, 1 - v1, u1 - u0, v1 - v0);
		ctx.clip();
		for (let u = Math.floor(u0); u < u1; u++) for (let v = Math.floor(v0); v < v1; v++) ctx.drawImage(image, u, -v, 1, 1);
		if (quad.tint) {
			ctx.globalCompositeOperation = "multiply";
			ctx.fillStyle = quad.tint;
			ctx.fillRect(u0, 1 - v1, u1 - u0, v1 - v0);
			ctx.globalCompositeOperation = "source-over";
		}
		const shade = quad.level || quad.open ? 0 : (SHADE[quad.face] ?? 0);
		if (shade) {
			ctx.fillStyle = `rgba(0, 0, 0, ${shade})`;
			ctx.fillRect(u0, 1 - v1, u1 - u0, v1 - v0);
		}
		ctx.restore();
	}
}
