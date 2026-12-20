/**
 * Blueprint graphs for the LuV-AE explorer.
 *
 * `graphs.json` ships coordinates and curved paths; neither is used here. Only the node and
 * edge relations are kept, then every graph is re-laid on a strict row / column grid and wired
 * with horizontal and vertical segments that run in the channels between cards.
 */
import { EXTERNAL_NAME, HUB_NAME, RECOVERY_NAME, STOCK_STAGE, type RawGraph, type RawGraphNode, type TopologyData } from "./luv-ae";

export type WireKind = "item" | "pipe" | "direct" | "feed" | "hold";

export const WIRE_KINDS: { key: WireKind; label: string }[] = [
	{ key: "item", label: "主网物品" },
	{ key: "pipe", label: "流体管道" },
	{ key: "direct", label: "定向导管" },
	{ key: "feed", label: "外供物品" },
	{ key: "hold", label: "源端留存" }
];

export type NodeRole = "hub" | "machine" | "stage" | "port" | "store" | "source";

export interface GraphNode {
	id: string;
	title: string;
	sub: string;
	extra?: string;
	role: NodeRole;
	url?: string;
	/** Transport node key when the card is one recipe on a machine. */
	ref?: string;
	/** Lane index on the overview, used for the accent stripe. */
	lane?: number;
	row: number;
	col: number;
	/** Number of columns a bus bar covers. */
	span?: number;
}

export interface GraphEdge {
	src: string;
	dst: string;
	kind: WireKind;
	label: string;
	detail: string;
	both?: boolean;
}

export interface GraphModel {
	nodes: GraphNode[];
	edges: GraphEdge[];
	cols: number;
}

export interface LaidNode extends GraphNode {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface LaidEdge extends GraphEdge {
	index: number;
	d: string;
	/** Arrowhead triangles as SVG point lists. */
	heads: string[];
	lx: number;
	ly: number;
}

export interface GraphLayout {
	w: number;
	h: number;
	nodes: LaidNode[];
	edges: LaidEdge[];
}

const asKind = (kind: string): WireKind => (WIRE_KINDS.some(k => k.key === kind) ? (kind as WireKind) : "item");

/* ------------------------------------------------------------------ */
/* Models                                                              */
/* ------------------------------------------------------------------ */

/**
 * Overview: bus bars for the external network (top) and fluid recovery (bottom), a feed row,
 * then one row per lane. The abnormal-check buffer sits beside the feed chest it belongs to.
 */
export function buildHomeGraph(db: TopologyData, raw: RawGraph): GraphModel {
	const holdStage = "异常检查";
	const lanes = db.lanes.map(lane => lane.filter(name => name !== holdStage));
	const cols = Math.max(4, ...lanes.map(l => l.length));
	const place = new Map<string, Pick<GraphNode, "row" | "col" | "span" | "lane">>();
	place.set(EXTERNAL_NAME, { row: 0, col: 0, span: cols });
	place.set(holdStage, { row: 1, col: 0 });
	place.set("统一投料", { row: 1, col: 1 });
	place.set(HUB_NAME, { row: 1, col: 2 });
	for (const [li, lane] of lanes.entries()) {
		for (const [ci, name] of lane.entries()) place.set(name, { row: 2 + li, col: ci, lane: li });
	}
	place.set(RECOVERY_NAME, { row: 2 + lanes.length, col: 0, span: cols });

	const nodes: GraphNode[] = [];
	for (const n of raw.nodes) {
		const at = place.get(n.id);
		if (!at) continue;
		const role: NodeRole = n.kind === "hub" ? "hub" : n.kind === "source" ? "source" : n.kind === "store" ? "store" : "stage";
		nodes.push({ id: n.id, title: n.title, sub: n.sub, role, url: n.url, ...at });
	}
	const known = new Set(nodes.map(n => n.id));
	const edges = raw.edges
		.filter(e => known.has(e.src) && known.has(e.dst))
		.map(e => ({ src: e.src, dst: e.dst, kind: asKind(e.kind), label: e.label, detail: e.detail, both: e.both }));
	return { nodes, edges, cols };
}

const IN = "in:";
const OUT = "out:";

/**
 * Stage sub-graph with a hard boundary: only machines hosted by this stage are drawn.
 *
 * - Items that leave through main-net sorting converge on one 分拣主网 card (finished products
 *   on 成品归仓); which machine the ore dictionary finally picks is not this graph's business.
 * - Items arriving through sorting converge on 分拣主网 → ME 接口.
 * - Only links that bypass sorting (fluid pipes, directed conduits, external feeds, recovery)
 *   name their peer, and only at stage level.
 */
export function buildUnitGraph(db: TopologyData, raw: RawGraph, stage: string): GraphModel {
	const byId = new Map(raw.nodes.map(n => [n.id, n]));
	const isExternal = (n: RawGraphNode) =>
		n.kind === "shared" ||
		n.kind === "source" ||
		n.id.startsWith("outside:") ||
		n.id.includes("@") ||
		n.id === HUB_NAME ||
		n.id === RECOVERY_NAME ||
		(n.id !== stage && (Boolean(db.stages[n.id]) || n.id === STOCK_STAGE));
	const macroOf = (n: RawGraphNode): string => {
		if (n.kind === "shared" && n.host) return n.host;
		if (n.id.startsWith("outside:")) return n.sub;
		if (n.id.includes("@")) return n.id.split("@")[0];
		if (n.kind === "source" && !db.stages[n.id] && n.id !== EXTERNAL_NAME) return n.title;
		return n.id;
	};
	const hasInterface = byId.has("interface");

	const merged = new Map<string, { src: string; dst: string; kind: WireKind; labels: string[]; details: string[] }>();
	const add = (src: string, dst: string, kind: WireKind, label: string, detail: string) => {
		if (src === dst) return;
		const key = `${src}|${dst}|${kind}`;
		const hit = merged.get(key) ?? { src, dst, kind, labels: [], details: [] };
		if (!hit.labels.includes(label)) hit.labels.push(label);
		if (!hit.details.includes(detail)) hit.details.push(detail);
		merged.set(key, hit);
	};

	for (const e of raw.edges) {
		const a = byId.get(e.src);
		const b = byId.get(e.dst);
		if (!a || !b) continue;
		const kind = asKind(e.kind);
		const aOut = isExternal(a);
		const bOut = isExternal(b);
		if (aOut && bOut) continue;
		if (!aOut && !bOut) {
			add(a.id, b.id, kind, e.label, e.detail);
		} else if (!aOut) {
			const macro = macroOf(b);
			const viaSort = kind === "item" && macro !== STOCK_STAGE;
			add(a.id, OUT + (viaSort ? HUB_NAME : macro), kind, e.label, viaSort ? `${e.detail}\n经主网分拣 → ${macro}` : e.detail);
		} else if (kind === "item" && hasInterface) {
			const from = macroOf(a);
			add(IN + HUB_NAME, "interface", kind, e.label, from === HUB_NAME ? e.detail : `${e.detail}\n来自 ${from}，经主网分拣`);
			if (b.id !== "interface") add("interface", b.id, kind, e.label, e.detail);
		} else {
			add(IN + macroOf(a), b.id, kind, e.label, e.detail);
		}
	}

	const edges: GraphEdge[] = Array.from(merged.values(), m => ({
		src: m.src,
		dst: m.dst,
		kind: m.kind,
		label: m.labels.length > 2 ? `${m.labels[0]} 等 ${m.labels.length} 项` : m.labels.join("、"),
		detail: m.details.join("\n")
	}));

	const used = new Set(edges.flatMap(e => [e.src, e.dst]));
	const local: GraphNode[] = raw.nodes
		.filter(n => !isExternal(n) && (used.has(n.id) || n.id === stage))
		.map(n => ({
			id: n.id,
			title: n.title,
			sub: n.sub,
			extra: n.extra,
			role: n.id === "interface" ? "hub" : n.kind === "machine" ? "machine" : "store",
			url: n.url,
			ref: n.ref,
			row: 0,
			col: 0
		}));
	local.sort((x, y) => Number(y.id === "interface") - Number(x.id === "interface"));

	const boundary = (id: string): GraphNode => {
		const incoming = id.startsWith(IN);
		const name = id.slice(incoming ? IN.length : OUT.length);
		const base = { id, title: name, row: 0, col: 0 };
		if (name === HUB_NAME)
			return {
				...base,
				role: "hub",
				sub: incoming ? "按矿典卡分入本环节" : "回主网 · 矿典卡自动分流",
				url: incoming ? "home" : `cards/${stage}`
			};
		if (name === EXTERNAL_NAME) return { ...base, role: "source", sub: "独立供料", url: `supply/环节/${stage}` };
		if (name === RECOVERY_NAME) return { ...base, role: "store", sub: "分罐回收余量", url: `links/回收/${stage}` };
		if (name === STOCK_STAGE) return { ...base, role: "store", sub: "终产物入库", url: `unit/${STOCK_STAGE}` };
		if (db.stages[name]) return { ...base, role: "port", sub: incoming ? "直连来源 · 不经主网" : "直连去向 · 不经主网", url: `unit/${name}` };
		return { ...base, role: "source", sub: incoming ? "来源" : "去向" };
	};
	const rank = (id: string) => {
		const name = id.replace(/^(in|out):/, "");
		const order = [HUB_NAME, EXTERNAL_NAME, STOCK_STAGE, RECOVERY_NAME].indexOf(name);
		return order < 0 ? 9 : order;
	};
	const band = (prefix: string) =>
		Array.from(used)
			.filter(id => id.startsWith(prefix))
			.sort((x, y) => rank(x) - rank(y))
			.map(boundary);
	const top = band(IN);
	const bottom = band(OUT);

	const cols = local.length <= 2 ? 3 : local.length <= 8 ? 4 : 5;
	let row = 0;
	const nodes: GraphNode[] = [];
	for (const group of [top, local, bottom]) {
		group.forEach((n, i) => {
			n.row = row + Math.floor(i / cols);
			n.col = i % cols;
			nodes.push(n);
		});
		row += Math.ceil(group.length / cols);
	}
	return { nodes, edges, cols };
}

/* ------------------------------------------------------------------ */
/* Orthogonal layout                                                   */
/* ------------------------------------------------------------------ */

export interface LayoutOptions {
	cardW?: number;
	cardH?: number;
}

const TRACK = 7;
const PORT_GAP = 12;
const H_PAD_TOP = 10;
const H_PAD_BOTTOM = 15;
const H_MID = 6;
const V_PAD = 11;
const HEAD_LEN = 7;
const HEAD_HALF = 4;

interface Segment {
	net: string;
	lo: number;
	hi: number;
}

/** Interval colouring: segments of one net share a track, different nets never overlap on one. */
function assignTracks(segments: Segment[]): { count: number; of: Map<string, number> } {
	const spans = new Map<string, { lo: number; hi: number }>();
	for (const s of segments) {
		const lo = Math.min(s.lo, s.hi);
		const hi = Math.max(s.lo, s.hi);
		const hit = spans.get(s.net);
		if (hit) {
			hit.lo = Math.min(hit.lo, lo);
			hit.hi = Math.max(hit.hi, hi);
		} else spans.set(s.net, { lo, hi });
	}
	const order = Array.from(spans.entries()).sort((a, b) => a[1].lo - b[1].lo || a[1].hi - b[1].hi);
	const ends: number[] = [];
	const of = new Map<string, number>();
	for (const [net, span] of order) {
		let t = ends.findIndex(end => end < span.lo);
		if (t < 0) t = ends.length;
		ends[t] = span.hi;
		of.set(net, t);
	}
	return { count: ends.length, of };
}

interface Route {
	edge: GraphEdge;
	index: number;
	net: string;
	straight?: boolean;
	/** Horizontal channel under the source (upper band) and above the target (lower band). */
	h1?: number;
	h2?: number;
	v: number;
}

/**
 * Cards sit on a grid. Wires leave a card at the bottom and enter at the top; neighbours in a
 * row are joined side to side. Each horizontal channel has an upper band for departing trunks
 * and a lower band for arriving ones, so a departing stub can never overlap an arriving one.
 */
export function layoutGraph(model: GraphModel, options: LayoutOptions = {}): GraphLayout {
	const cardW = options.cardW ?? 164;
	const cardH = options.cardH ?? 58;
	const cols = model.cols;
	const rows = Math.max(0, ...model.nodes.map(n => n.row)) + 1;
	const byId = new Map(model.nodes.map(n => [n.id, n]));
	const isBar = (n: GraphNode) => (n.span ?? 1) > 1;

	const outDeg = new Map<string, number>();
	const inDeg = new Map<string, number>();
	for (const e of model.edges) {
		outDeg.set(`${e.kind}|${e.src}`, (outDeg.get(`${e.kind}|${e.src}`) ?? 0) + 1);
		inDeg.set(`${e.kind}|${e.dst}`, (inDeg.get(`${e.kind}|${e.dst}`) ?? 0) + 1);
	}

	const routes: Route[] = [];
	const outKinds = new Map<string, WireKind[]>();
	const inKinds = new Map<string, WireKind[]>();
	const sidePairs = new Map<string, number[]>();
	const note = (map: Map<string, WireKind[]>, id: string, kind: WireKind) => {
		const list = map.get(id) ?? [];
		if (!list.includes(kind)) list.push(kind);
		map.set(id, list);
	};

	model.edges.forEach((edge, index) => {
		const s = byId.get(edge.src);
		const t = byId.get(edge.dst);
		if (!s || !t || s === t) return;
		const fanIn = (inDeg.get(`${edge.kind}|${edge.dst}`) ?? 0) > (outDeg.get(`${edge.kind}|${edge.src}`) ?? 0);
		const net = fanIn ? `${edge.kind}|d|${edge.dst}` : `${edge.kind}|s|${edge.src}`;
		if (!isBar(s) && !isBar(t) && s.row === t.row && Math.abs(s.col - t.col) === 1) {
			const key = [s.id, t.id].sort().join("|");
			sidePairs.set(key, [...(sidePairs.get(key) ?? []), index]);
			routes.push({ edge, index, net, straight: true, v: 0 });
			return;
		}
		note(outKinds, s.id, edge.kind);
		note(inKinds, t.id, edge.kind);
		let v: number;
		if (isBar(s)) v = t.col;
		else if (isBar(t)) v = s.col + 1;
		else if (fanIn) v = t.col < s.col ? s.col : s.col + 1;
		else v = s.col < t.col ? t.col : t.col + 1;
		routes.push({ edge, index, net, v, h1: isBar(s) ? undefined : s.row + 1, h2: isBar(t) ? undefined : t.row });
	});

	// Logical positions: vertical channel k = 2k, column c = 2c + 1 (rows and horizontal channels alike).
	const upper: Segment[][] = Array.from({ length: rows + 1 }, () => []);
	const lower: Segment[][] = Array.from({ length: rows + 1 }, () => []);
	const vertical: Segment[][] = Array.from({ length: cols + 1 }, () => []);
	for (const r of routes) {
		if (r.straight) continue;
		const s = byId.get(r.edge.src) as GraphNode;
		const t = byId.get(r.edge.dst) as GraphNode;
		if (r.h1 != null) upper[r.h1].push({ net: r.net, lo: 2 * s.col + 1, hi: 2 * r.v });
		if (r.h2 != null) lower[r.h2].push({ net: r.net, lo: 2 * r.v, hi: 2 * t.col + 1 });
		const from = r.h1 != null ? 2 * r.h1 - 0.25 : 2 * s.row + 1;
		const to = r.h2 != null ? 2 * r.h2 + 0.25 : 2 * t.row + 1;
		vertical[r.v].push({ net: r.net, lo: from, hi: to });
	}
	const upperTracks = upper.map(assignTracks);
	const lowerTracks = lower.map(assignTracks);
	const verticalTracks = vertical.map(assignTracks);

	// Pixel geometry.
	const vWidth = verticalTracks.map((t, k) => (t.count ? V_PAD * 2 + (t.count - 1) * TRACK : k === 0 || k === cols ? 10 : 22));
	const colX: number[] = [];
	const vX: number[] = [];
	let x = 0;
	for (let c = 0; c <= cols; c++) {
		vX[c] = x;
		x += vWidth[c];
		if (c < cols) {
			colX[c] = x;
			x += cardW;
		}
	}
	const width = x;

	const hHeight = upperTracks.map((u, k) => {
		const n = u.count + lowerTracks[k].count;
		if (!n) return k === 0 || k === rows ? 10 : 26;
		return H_PAD_TOP + u.count * TRACK + H_MID + lowerTracks[k].count * TRACK + H_PAD_BOTTOM;
	});
	const rowY: number[] = [];
	const hY: number[] = [];
	let y = 0;
	for (let r = 0; r <= rows; r++) {
		hY[r] = y;
		y += hHeight[r];
		if (r < rows) {
			rowY[r] = y;
			y += cardH;
		}
	}
	const height = y;

	const nodes: LaidNode[] = model.nodes.map(n => {
		const span = n.span ?? 1;
		// A bus bar also covers the channels on both sides so that every drop starts under it.
		const left = span > 1 ? vX[n.col] : colX[n.col];
		const right = span > 1 ? vX[n.col + span] + vWidth[n.col + span] : colX[n.col] + cardW;
		return { ...n, x: left, y: rowY[n.row], w: right - left, h: cardH };
	});
	const laid = new Map(nodes.map(n => [n.id, n]));

	const portX = (n: LaidNode, kinds: WireKind[] | undefined, kind: WireKind) => {
		const list = kinds ?? [kind];
		const i = Math.max(list.indexOf(kind), 0);
		return Math.round(n.x + n.w / 2 + (i - (list.length - 1) / 2) * PORT_GAP);
	};
	const upperY = (k: number, net: string) => hY[k] + H_PAD_TOP + (upperTracks[k].of.get(net) ?? 0) * TRACK;
	const lowerY = (k: number, net: string) => hY[k] + H_PAD_TOP + upperTracks[k].count * TRACK + H_MID + (lowerTracks[k].of.get(net) ?? 0) * TRACK;
	const trackX = (k: number, net: string) => vX[k] + V_PAD + (verticalTracks[k].of.get(net) ?? 0) * TRACK;

	const headDown = (px: number, py: number) => `${px - HEAD_HALF},${py - HEAD_LEN} ${px + HEAD_HALF},${py - HEAD_LEN} ${px},${py}`;
	const headUp = (px: number, py: number) => `${px - HEAD_HALF},${py + HEAD_LEN} ${px + HEAD_HALF},${py + HEAD_LEN} ${px},${py}`;
	const headRight = (px: number, py: number) => `${px - HEAD_LEN},${py - HEAD_HALF} ${px - HEAD_LEN},${py + HEAD_HALF} ${px},${py}`;
	const headLeft = (px: number, py: number) => `${px + HEAD_LEN},${py - HEAD_HALF} ${px + HEAD_LEN},${py + HEAD_HALF} ${px},${py}`;

	const edges: LaidEdge[] = [];
	for (const r of routes) {
		const s = laid.get(r.edge.src) as LaidNode;
		const t = laid.get(r.edge.dst) as LaidNode;
		const points: [number, number][] = [];
		const heads: string[] = [];

		if (r.straight) {
			const group = sidePairs.get([s.id, t.id].sort().join("|")) ?? [r.index];
			const py = Math.round(s.y + s.h / 2 + (group.indexOf(r.index) - (group.length - 1) / 2) * 12);
			const forward = t.x > s.x;
			const x1 = forward ? s.x + s.w : s.x;
			const x2 = forward ? t.x : t.x + t.w;
			points.push([x1, py], [x2, py]);
			heads.push(forward ? headRight(x2, py) : headLeft(x2, py));
			if (r.edge.both) heads.push(forward ? headLeft(x1, py) : headRight(x1, py));
		} else {
			const vx = trackX(r.v, r.net);
			const sy = s.y + s.h;
			if (r.h1 != null) {
				const sx = portX(s, outKinds.get(s.id), r.edge.kind);
				const y1 = upperY(r.h1, r.net);
				points.push([sx, sy], [sx, y1], [vx, y1]);
				if (r.edge.both) heads.push(headUp(sx, sy));
			} else {
				points.push([vx, sy]);
				if (r.edge.both) heads.push(headUp(vx, sy));
			}
			if (r.h2 != null) {
				const tx = portX(t, inKinds.get(t.id), r.edge.kind);
				const y2 = lowerY(r.h2, r.net);
				points.push([vx, y2], [tx, y2], [tx, t.y]);
				heads.push(headDown(tx, t.y));
			} else {
				points.push([vx, t.y]);
				heads.push(headDown(vx, t.y));
			}
		}

		// Drop zero-length hops, then pick the longest segment as the label anchor.
		const path = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
		// Stop the stroke inside each arrowhead so its square end never pokes past the tip.
		const tuck = (end: [number, number], toward: [number, number]) => {
			end[0] += Math.sign(toward[0] - end[0]) * (HEAD_LEN - 2);
			end[1] += Math.sign(toward[1] - end[1]) * (HEAD_LEN - 2);
		};
		const last = path.length - 1;
		const tip: [number, number] = [path[last][0], path[last][1]];
		const tail: [number, number] = [path[0][0], path[0][1]];
		path[last] = tip;
		tuck(tip, path[last - 1]);
		if (r.edge.both) {
			path[0] = tail;
			tuck(tail, path[1]);
		}
		let best = 0;
		let lx = path[0][0];
		let ly = path[0][1];
		for (let i = 1; i < path.length; i++) {
			const len = Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
			if (len > best) {
				best = len;
				lx = (path[i][0] + path[i - 1][0]) / 2;
				ly = (path[i][1] + path[i - 1][1]) / 2;
			}
		}
		const d = path.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");
		edges.push({ ...r.edge, index: r.index, d, heads, lx, ly });
	}
	edges.sort((a, b) => a.index - b.index);
	return { w: width, h: height, nodes, edges };
}
