/** WebGL viewer for block scenes. Only ever loaded through a dynamic import, so three.js stays out of the first load. */
import {
	AmbientLight,
	BufferGeometry,
	CanvasTexture,
	Color,
	DirectionalLight,
	DoubleSide,
	Float32BufferAttribute,
	FrontSide,
	GridHelper,
	Group,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	MeshLambertMaterial,
	NearestFilter,
	NearestMipmapLinearFilter,
	PerspectiveCamera,
	Raycaster,
	RepeatWrapping,
	SRGBColorSpace,
	Scene as ThreeScene,
	Vector2,
	Vector3,
	WebGLRenderer,
	type Material,
	type Texture
} from "three";
import { FACE_NORMALS, sceneBounds, type Scene } from "./luv-ae-3d.ts";
import { buildQuads, loadTextures, type Quad } from "./luv-ae-mesh.ts";

export interface ViewerOptions {
	dark: boolean;
	/** Accessible name of the drawing. */
	label: string;
	/** A click on a part, or on empty space. */
	onpick: (part: string) => void;
	onhover: (part: string) => void;
	onreset: () => void;
	/** The browser dropped the WebGL context for good. */
	onlost: () => void;
}

const HOME = { theta: Math.PI / 5, phi: Math.PI / 3.1 };
const TAP_SLOP = 5;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export class BlockViewer {
	private renderer: WebGLRenderer;
	private world = new ThreeScene();
	private camera = new PerspectiveCamera(32, 1, 0.1, 2000);
	private ambient = new AmbientLight();
	private sun = new DirectionalLight();
	private fill = new DirectionalLight();
	private content = new Group();
	private grid?: GridHelper;
	private meshes: { mesh: Mesh; parts: string[] }[] = [];
	private textures = new Map<string, Texture>();
	private scene?: Scene;
	private selected = "";
	private maxY = Infinity;
	private dark: boolean;
	private theta = HOME.theta;
	private phi = HOME.phi;
	private distance = 10;
	private fit = 10;
	private target = new Vector3();
	private home = new Vector3();
	private corners: Vector3[] = [];
	private frame = 0;
	private build = 0;
	private disposed = false;
	private pointers = new Map<number, { x: number; y: number }>();
	private travelled = 0;
	private pinch = 0;
	private abort = new AbortController();
	private resize: ResizeObserver;

	constructor(
		private host: HTMLElement,
		private options: ViewerOptions
	) {
		this.dark = options.dark;
		this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
		this.renderer.outputColorSpace = SRGBColorSpace;
		const canvas = this.renderer.domElement;
		canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y;";
		canvas.tabIndex = 0;
		canvas.setAttribute("role", "application");
		this.setLabel(options.label);
		host.append(canvas);
		this.sun.position.set(6, 10, 8);
		this.fill.position.set(-8, 3, -6);
		this.world.add(this.ambient, this.sun, this.fill, this.content);
		this.applyTheme();
		const { signal } = this.abort;
		canvas.addEventListener("pointerdown", this.onDown, { signal });
		canvas.addEventListener("pointermove", this.onMove, { signal });
		canvas.addEventListener("pointerup", this.onUp, { signal });
		canvas.addEventListener("pointercancel", this.onCancel, { signal });
		canvas.addEventListener("pointerleave", () => this.options.onhover(""), { signal });
		canvas.addEventListener("contextmenu", e => e.preventDefault(), { signal });
		canvas.addEventListener("wheel", this.onWheel, { signal, passive: false });
		canvas.addEventListener("keydown", this.onKey, { signal });
		canvas.addEventListener("webglcontextlost", () => !this.disposed && this.options.onlost(), { signal });
		this.resize = new ResizeObserver(() => this.layout());
		this.resize.observe(host);
		this.layout();
	}

	/** Show a scene. The camera is re-framed only when `reframe` is set. */
	async setScene(scene: Scene, { reframe = true } = {}): Promise<void> {
		this.scene = scene;
		if (reframe) {
			this.selected = "";
			this.maxY = Infinity;
			const { min, max } = sceneBounds(scene);
			this.home.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
			this.fit = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
			this.corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i =>
				new Vector3(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]).sub(this.home)
			);
			this.grid?.dispose();
			this.grid?.removeFromParent();
			const cells = Math.ceil(Math.max(max[0] - min[0], max[2] - min[2]) + 4);
			this.grid = new GridHelper(cells, Math.min(cells, 60));
			this.grid.position.set(Math.round(this.home.x), min[1] - 0.01, Math.round(this.home.z));
			this.world.add(this.grid);
			this.applyTheme();
			this.reset();
		}
		await this.rebuild();
	}

	async select(part: string): Promise<void> {
		if (part === this.selected) return;
		this.selected = part;
		await this.rebuild();
	}

	async setMaxY(maxY: number): Promise<void> {
		if (maxY === this.maxY) return;
		this.maxY = maxY;
		await this.rebuild();
	}

	setLabel(label: string) {
		this.renderer.domElement.setAttribute("aria-label", `${label}，3D 视图。方向键旋转，加减号缩放，0 复位，Esc 取消高亮。`);
	}

	setDark(dark: boolean) {
		this.dark = dark;
		this.applyTheme();
		this.render();
	}

	reset() {
		this.theta = HOME.theta;
		this.phi = HOME.phi;
		this.target.copy(this.home);
		this.distance = this.fitDistance();
		this.render();
	}

	rotate(dx: number, dy: number) {
		this.theta -= dx;
		this.phi = clamp(this.phi - dy, 0.08, Math.PI - 0.35);
		this.render();
	}

	zoom(factor: number) {
		const fit = this.fitDistance();
		this.distance = clamp(this.distance * factor, Math.min(3, fit * 0.2), fit * 2.5);
		this.render();
	}

	dispose() {
		this.disposed = true;
		cancelAnimationFrame(this.frame);
		this.abort.abort();
		this.resize.disconnect();
		this.clear();
		this.grid?.dispose();
		for (const texture of this.textures.values()) texture.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
		this.renderer.domElement.remove();
	}

	/** Distance at which the whole scene just fits from the home angle. */
	private fitDistance() {
		const tan = Math.tan((this.camera.fov * Math.PI) / 360) * 0.94;
		const toward = new Vector3().setFromSphericalCoords(1, HOME.phi, HOME.theta);
		const right = new Vector3(Math.cos(HOME.theta), 0, -Math.sin(HOME.theta));
		const up = new Vector3().crossVectors(toward, right);
		return Math.max(
			1,
			...this.corners.map(c => c.dot(toward) + Math.max(Math.abs(c.dot(up)) / tan, Math.abs(c.dot(right)) / (tan * this.camera.aspect)))
		);
	}

	private layout() {
		const { clientWidth, clientHeight } = this.host;
		if (!clientWidth || !clientHeight) return;
		const before = this.fitDistance();
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.renderer.setSize(clientWidth, clientHeight, false);
		this.camera.aspect = clientWidth / clientHeight;
		this.camera.updateProjectionMatrix();
		this.distance *= this.fitDistance() / before;
		this.render();
	}

	private applyTheme() {
		this.ambient.intensity = this.dark ? 2.6 : 2.3;
		this.ambient.color.set(this.dark ? "#cdd6f4" : "#ffffff");
		this.sun.intensity = this.dark ? 2.6 : 2.2;
		this.sun.color.set(this.dark ? "#e6e9ff" : "#fff6e8");
		this.fill.intensity = this.dark ? 1.3 : 0.6;
		this.fill.color.set(this.dark ? "#89b4fa" : "#dce6ff");
		if (this.grid) {
			const material = this.grid.material as LineBasicMaterial;
			material.vertexColors = false;
			material.color.set(this.dark ? "#585b70" : "#acb0be");
			material.transparent = true;
			material.opacity = 0.45;
			material.needsUpdate = true;
		}
	}

	private clear() {
		for (const child of [...this.content.children]) {
			child.removeFromParent();
			if (child instanceof Mesh || child instanceof LineSegments) {
				child.geometry.dispose();
				(child.material as Material).dispose();
			}
		}
		this.meshes = [];
	}

	private async rebuild() {
		if (!this.scene) return;
		const build = ++this.build;
		const quads = buildQuads(this.scene, { selected: this.selected, maxY: this.maxY });
		const images = await loadTextures(quads);
		// A newer scene or selection may have started while textures were loading.
		if (this.disposed || build !== this.build) return;
		for (const [name, image] of images) {
			if (this.textures.has(name)) continue;
			const texture = new CanvasTexture(image);
			texture.colorSpace = SRGBColorSpace;
			texture.magFilter = NearestFilter;
			// Crisp up close; mipmaps keep distant blocks from flickering.
			texture.minFilter = NearestMipmapLinearFilter;
			texture.wrapS = RepeatWrapping;
			texture.wrapT = RepeatWrapping;
			this.textures.set(name, texture);
		}
		this.clear();
		const groups = new Map<string, Quad[]>();
		for (const quad of quads) {
			const key = [quad.tex, quad.lit, quad.open, quad.fluid, quad.level > 0].join("|");
			const group = groups.get(key);
			if (group) group.push(quad);
			else groups.set(key, [quad]);
		}
		for (const group of groups.values()) this.content.add(this.meshOf(group));
		if (this.selected) this.content.add(this.outline(quads.filter(q => q.lit && q.level === 0)));
		this.render();
	}

	private meshOf(quads: Quad[]): Mesh {
		const { tex, lit, open, fluid, level } = quads[0];
		const position: number[] = [];
		const normal: number[] = [];
		const uv: number[] = [];
		const color: number[] = [];
		const index: number[] = [];
		const tint = new Color();
		for (const quad of quads) {
			const n = FACE_NORMALS[quad.face];
			const lift = quad.level * 0.004;
			const start = position.length / 3;
			for (const corner of quad.corners) {
				position.push(corner[0] + n[0] * lift, corner[1] + n[1] * lift, corner[2] + n[2] * lift);
				normal.push(...n);
			}
			const [u0, v0, u1, v1] = quad.uv;
			uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
			tint.set(quad.tint ?? "#ffffff");
			for (let i = 0; i < 4; i++) color.push(tint.r, tint.g, tint.b);
			index.push(start, start + 1, start + 2, start, start + 2, start + 3);
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
		geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
		geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
		geometry.setAttribute("color", new Float32BufferAttribute(color, 3));
		geometry.setIndex(index);
		const material = new MeshLambertMaterial({
			map: this.textures.get(tex),
			vertexColors: true,
			alphaTest: open && !fluid ? (lit ? 0.4 : 0.05) : 0,
			transparent: fluid || !lit,
			opacity: lit ? (fluid ? 0.72 : 1) : 0.1,
			depthWrite: lit && !fluid,
			side: open && level === 0 && !fluid ? DoubleSide : FrontSide
		});
		const mesh = new Mesh(geometry, material);
		mesh.renderOrder = lit ? 1 : 0;
		this.meshes.push({ mesh, parts: quads.map(q => q.part) });
		return mesh;
	}

	/** Edges that belong to one face only, i.e. the silhouette of the selected blocks rather than every seam. */
	private outline(quads: Quad[]): LineSegments {
		const edges = new Map<string, { points: number[]; faces: Set<string>; count: number }>();
		for (const { corners, face } of quads) {
			for (let i = 0; i < 4; i++) {
				const a = corners[i];
				const b = corners[(i + 1) % 4];
				const key = [a.join(), b.join()].sort().join("|");
				const edge = edges.get(key);
				if (edge) {
					edge.faces.add(face);
					edge.count++;
				} else edges.set(key, { points: [...a, ...b], faces: new Set([face]), count: 1 });
			}
		}
		const position = [...edges.values()].filter(e => e.count === 1 || e.faces.size > 1).flatMap(e => e.points);
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
		const lines = new LineSegments(geometry, new LineBasicMaterial({ color: this.dark ? "#f9e2af" : "#d20f39", depthTest: false }));
		lines.renderOrder = 5;
		return lines;
	}

	private render() {
		if (this.frame || this.disposed) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = 0;
			const flat = Math.sin(this.phi) * this.distance;
			this.camera.position.set(
				this.target.x + flat * Math.sin(this.theta),
				this.target.y + Math.cos(this.phi) * this.distance,
				this.target.z + flat * Math.cos(this.theta)
			);
			this.camera.near = Math.max(0.05, this.distance / 200);
			this.camera.far = this.distance + this.fit * 6 + 50;
			this.camera.updateProjectionMatrix();
			this.camera.lookAt(this.target);
			this.renderer.render(this.world, this.camera);
		});
	}

	private partAt(event: PointerEvent): string {
		const rect = this.renderer.domElement.getBoundingClientRect();
		const point = new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
		const ray = new Raycaster();
		ray.setFromCamera(point, this.camera);
		const hit = ray.intersectObjects(
			this.meshes.map(m => m.mesh),
			false
		)[0];
		const owner = hit && this.meshes.find(m => m.mesh === hit.object);
		return owner && hit.faceIndex != null ? owner.parts[Math.floor(hit.faceIndex / 2)] : "";
	}

	private pan(dx: number, dy: number) {
		const scale = (2 * this.distance * Math.tan((this.camera.fov * Math.PI) / 360)) / this.host.clientHeight;
		const right = new Vector3().setFromMatrixColumn(this.camera.matrix, 0);
		const up = new Vector3().setFromMatrixColumn(this.camera.matrix, 1);
		this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
		this.render();
	}

	private spread() {
		const [a, b] = [...this.pointers.values()];
		return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
	}

	private onDown = (event: PointerEvent) => {
		this.renderer.domElement.setPointerCapture(event.pointerId);
		if (!this.pointers.size) this.travelled = 0;
		this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		this.pinch = this.spread();
	};

	private onMove = (event: PointerEvent) => {
		const last = this.pointers.get(event.pointerId);
		if (!last) {
			if (event.pointerType === "mouse") this.options.onhover(this.partAt(event));
			return;
		}
		const dx = event.clientX - last.x;
		const dy = event.clientY - last.y;
		this.travelled += Math.abs(dx) + Math.abs(dy);
		this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		if (this.pointers.size > 1) {
			const spread = this.spread();
			if (this.pinch && spread) this.zoom(this.pinch / spread);
			this.pinch = spread;
			this.pan(dx / 2, dy / 2);
		} else if (event.shiftKey || event.buttons & 6) this.pan(dx, dy);
		else if (this.travelled > TAP_SLOP) this.rotate(dx * 0.008, dy * 0.008);
	};

	private onUp = (event: PointerEvent) => {
		const single = this.pointers.size === 1;
		this.pointers.delete(event.pointerId);
		this.pinch = 0;
		if (single && this.travelled <= TAP_SLOP && event.button === 0) this.options.onpick(this.partAt(event));
	};

	private onCancel = (event: PointerEvent) => {
		this.pointers.delete(event.pointerId);
		this.pinch = 0;
		this.travelled = Infinity;
	};

	private onKey = (event: KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const step = 0.15;
		switch (event.key) {
			case "ArrowLeft":
				this.rotate(-step, 0);
				break;
			case "ArrowRight":
				this.rotate(step, 0);
				break;
			case "ArrowUp":
				this.rotate(0, -step);
				break;
			case "ArrowDown":
				this.rotate(0, step);
				break;
			case "+":
			case "=":
				this.zoom(0.85);
				break;
			case "-":
				this.zoom(1.18);
				break;
			case "0":
				this.options.onreset();
				break;
			case "Escape":
				this.options.onpick("");
				break;
			default:
				return;
		}
		event.preventDefault();
	};

	/** The page keeps scrolling until the reader has clicked into the viewport or holds Ctrl. */
	private onWheel = (event: WheelEvent) => {
		if (!event.ctrlKey && document.activeElement !== this.renderer.domElement) return;
		event.preventDefault();
		this.zoom(Math.exp(clamp(event.deltaY, -120, 120) * 0.0015));
	};
}
