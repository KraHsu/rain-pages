/**
 * Blueprint graphs for the LuV-AE explorer.
 *
 * `graphs.json` ships coordinates and curved paths; neither is used here. Only the node and
 * edge relations are kept, then every graph is re-laid on a strict row / column grid and wired
 * with horizontal and vertical segments that run in the channels between cards.
 */
import {
	ELECTRO_STAGE,
	EXTERNAL_NAME,
	HUB_NAME,
	RECOVERY_NAME,
	STOCK_STAGE,
	formatCount,
	type RawGraph,
	type RawGraphNode,
	type TopologyData,
	type TransportEdge
} from "./luv-ae.ts";

export type WireKind = "item" | "subnet" | "pipe" | "draw" | "feed" | "hold";

export const WIRE_KINDS: { key: WireKind; label: string }[] = [
	{ key: "item", label: "物品分拣" },
	{ key: "subnet", label: "AE 子网" },
	{ key: "pipe", label: "流体管道" },
	{ key: "draw", label: "主网取料" },
	{ key: "feed", label: "主网补库" },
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
	/** Transport node keys of every recipe this physical machine runs. */
	refs?: string[];
	/** The machine also does the stage's ordinary duty (e.g. sieving washed ore). */
	general?: boolean;
	/** Deep-link targets that should select this card. */
	urls?: string[];
	/** Transfers between two recipes on this machine. Fluid returns get dedicated side ports. */
	loops?: NodeLoop[];
	/** Stage hosting a boundary device. */
	stage?: string;
	/** Lane index on the overview, used for the accent stripe. */
	lane?: number;
	row: number;
	col: number;
	/** Number of columns a bus bar covers. */
	span?: number;
}

export interface NodeLoop {
	kind: WireKind;
	label: string;
	detail: string;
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
	card?: { w: number; h: number };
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
	/** Clickable space inside a return bend. lx/ly stay on the stroke like other wires. */
	bend?: { x: number; y: number; w: number; h: number };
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
 * Device groups of a processing stage, named 「环节-机器-X号」.
 * `network.machine` reads like "工业筛选机 1–2 号" or "七路流体提取机".
 */
export function stageDevices(db: TopologyData, stage: string): string[] {
	const info = db.stages[stage];
	if (!info?.setup) return [];
	// Identical parallel units share one card and one set of edges, including shared recipes.
	const { parallel, gases } = info.network;
	if (parallel?.length) return [`${stage}-${info.setup.machine}-${parallel[0]}–${parallel.at(-1)}号`];
	if (gases?.length) return gases.map((_, i) => `${stage}-${info.setup!.machine}-${i + 1}号`);
	const text = info.network.machine;
	const numbered = /^(.+?)\s*(\d+)(?:\s*[–-]\s*(\d+))?\s*号$/.exec(text);
	if (numbered) {
		const from = Number(numbered[2]);
		const to = Number(numbered[3] ?? numbered[2]);
		return Array.from({ length: to - from + 1 }, (_, i) => `${stage}-${numbered[1]}-${from + i}号`);
	}
	const ways = "二三四五六七八九".indexOf(text[0]);
	if (ways >= 0 && text[1] === "路") return Array.from({ length: ways + 2 }, (_, i) => `${stage}-${info.setup?.machine}-${i + 1}号`);
	return [`${stage}-${text}-1号`];
}

/**
 * Stage sub-graph with a hard boundary and one card per functional group.
 *
 * - Recipes sharing a machine collapse into that machine's card, named 「环节-机器-X号」.
 *   Transfers between recipes of one machine stay on its card until layout.
 * - Solids cross the stage boundary via 分拣主网. Writes use the stage ME interface, while
 *   stock withdrawals go to the consuming machine's main-net input bus.
 * - Fluid pipes name the peer machine port and
 *   stay one wire per material, so several routes between two cards remain distinguishable.
 */
export function buildUnitGraph(db: TopologyData, raw: RawGraph, stage: string): GraphModel {
	const tr = db.transport;
	const byId = new Map(raw.nodes.map(n => [n.id, n]));
	const isExternal = (n: RawGraphNode) =>
		n.kind === "shared" ||
		n.kind === "source" ||
		n.id.startsWith("outside:") ||
		n.id.includes("@") ||
		n.id === HUB_NAME ||
		n.id === RECOVERY_NAME ||
		(n.kind === "store" && typeof n.url === "string" && n.url.startsWith("unit/") && n.url.split("/")[1] !== stage) ||
		(n.id !== stage && (Boolean(db.stages[n.id]) || n.id === STOCK_STAGE));
	const macroOf = (n: RawGraphNode): string => {
		if (n.kind === "shared" && n.host) return n.host;
		if (n.id.startsWith("outside:")) return n.sub;
		if (n.id.includes("@")) return n.id.split("@")[0];
		if (n.kind === "store" && n.url?.startsWith("unit/")) return n.url.split("/")[1];
		if (n.kind === "source" && !db.stages[n.id] && n.id !== EXTERNAL_NAME) return n.title;
		return n.id;
	};
	/** A bus-like endpoint keeps one bundled wire per kind; a machine peer keeps one wire per material. */
	const isBus = (macro: string) => !db.stages[macro] || macro === STOCK_STAGE;
	const peerOf = (n: RawGraphNode): { name: string; host?: string } => {
		const macro = macroOf(n);
		if (isBus(macro)) return { name: macro };
		const ref = n.ref ?? (n.id.startsWith("outside:") ? n.id.slice("outside:".length) : undefined);
		const device = ref ? tr.nodes[ref] : undefined;
		if (device) return { name: device.device, host: device.host };
		if (n.kind === "store") return { name: n.id, host: macro };
		const devices = stageDevices(db, macro);
		return { name: devices.length === 1 ? devices[0] : macro, host: macro };
	};
	const localIds = (n: RawGraphNode): string[] => {
		const device = n.ref ? tr.nodes[n.ref]?.device : undefined;
		if (device) return [device];
		if (n.id === stage && n.kind === "machine") {
			const devices = stageDevices(db, stage);
			if (devices.length) return devices;
		}
		return [n.id];
	};
	const hasInterface = byId.has("interface");
	const { gases, parallel, readItems } = db.stages[stage].network;
	const gasByDevice = new Map(stageDevices(db, stage).map((id, i) => [id, gases?.[i]]));

	const merged = new Map<string, { src: string; dst: string; kind: WireKind; labels: string[]; details: string[] }>();
	// Count destinations after recipe aliases and parallel machines resolve to their cards.
	const interfaceTargets = new Set<string>();
	const loops = new Map<string, NodeLoop[]>();
	const peers = new Map<string, { name: string; host?: string }>();
	const add = (src: string, dst: string, kind: WireKind, label: string, detail: string, bundle: boolean, material = label) => {
		const gas = gasByDevice.get(src) ?? gasByDevice.get(dst);
		if (gas && kind === "item") {
			label = `粗${gas.replace(/气$/, "")}冰`;
			detail = label;
		}
		if (kind === "draw" && readItems?.length && dst === OUT + HUB_NAME) label = `${readItems.length} 种库存只读`;
		if (src === dst) {
			const list = loops.get(src) ?? [];
			const existing = list.find(l => l.label === label && l.kind === kind);
			if (!existing) list.push({ kind, label, detail });
			else if (!existing.detail.split("\n").includes(detail)) existing.detail += `\n${detail}`;
			loops.set(src, list);
			return;
		}
		const fromInterface = src === "interface" && kind === "item";
		if (fromInterface) interfaceTargets.add(dst);
		// Every device uses one subnet connection per direction, including same-machine recipe returns.
		const key = bundle || fromInterface || kind === "subnet" ? `${src}|${dst}|${kind}` : `${src}|${dst}|${kind}|${material}`;
		const hit = merged.get(key) ?? { src, dst, kind, labels: [], details: [] };
		if (!hit.labels.includes(label)) hit.labels.push(label);
		if (!hit.details.includes(detail)) hit.details.push(detail);
		merged.set(key, hit);
	};

	for (const e of raw.edges) {
		// The overview data bundles multiple fluids into some labels. Rebuild pipes from recipes below.
		if (e.kind === "pipe") continue;
		const a = byId.get(e.src);
		const b = byId.get(e.dst);
		if (!a || !b) continue;
		const kind = asKind(e.kind);
		const aOut = isExternal(a);
		const bOut = isExternal(b);
		if (aOut && bOut) continue;
		if (!aOut && !bOut) {
			if (kind === "item" && hasInterface && (b.id === "interface" || (a.id === stage && b.id === stage))) {
				for (const x of localIds(a)) add(x, OUT + HUB_NAME, kind, e.label, `${e.detail}\n经主网分拣 → ${stage}`, true);
				add(IN + HUB_NAME, "interface", kind, e.label, `${e.detail}\n来自 ${stage}，经主网分拣`, true);
				if (b.id !== "interface") for (const y of localIds(b)) add("interface", y, kind, e.label, e.detail, false);
			} else {
				for (const x of localIds(a)) for (const y of localIds(b)) add(x, y, kind, e.label, e.detail, false);
			}
		} else if (!aOut) {
			const macro = macroOf(b);
			if (kind === "item") {
				const detail = macro === HUB_NAME ? e.detail : `${e.detail}\n经主网分拣 → ${macro}`;
				for (const x of localIds(a)) add(x, OUT + HUB_NAME, kind, e.label, detail, true);
			} else {
				const peer = peerOf(b);
				peers.set(OUT + peer.name, peer);
				for (const x of localIds(a)) add(x, OUT + peer.name, kind, e.label, e.detail, isBus(macro));
			}
		} else if (kind === "item" && hasInterface) {
			const from = macroOf(a);
			add(IN + HUB_NAME, "interface", kind, e.label, from === HUB_NAME ? e.detail : `${e.detail}\n来自 ${from}，经主网分拣`, true);
			if (b.id !== "interface") for (const y of localIds(b)) add("interface", y, kind, e.label, e.detail, false);
		} else {
			const peer = peerOf(a);
			peers.set(IN + peer.name, peer);
			for (const y of localIds(b)) add(IN + peer.name, y, kind, e.label, e.detail, isBus(macroOf(a)));
		}
	}

	// A recipe's host is the physical stage, even when it is a step of another processing line.
	const pipeEnd = (ref: string, host: string, prefix: string) => {
		const local = byId.get(ref);
		if (local && !isExternal(local)) return localIds(local)[0];
		const device = tr.nodes[ref]?.device;
		if (host === stage) return device ?? ref;
		const name = device ?? (db.stages[ref] ? stageDevices(db, ref)[0] : ref);
		const id = prefix + name;
		peers.set(id, { name, host });
		return id;
	};
	const pipeDetail = (e: TransportEdge) => {
		const from = tr.nodes[e.src];
		const to = tr.nodes[e.dst];
		const source = from ? `${from.task}（每批产 ${formatCount(e.qty)} L）` : e.src;
		const target = to?.task ?? e.dst;
		const dose = e.demand == null ? "" : `（每批用 ${formatCount(e.demand)} L）`;
		const mode = e.recover ? "余量回收" : e.mode;
		return `${e.name}${mode ? ` · ${mode}` : ""}　${source} → ${target}${dose}${e.note ? `。${e.note}` : ""}`;
	};
	for (const e of [...tr.edges, ...tr.feeds, ...tr.pipes]) {
		if (!e.fluid || (e.source !== stage && e.target !== stage)) continue;
		add(pipeEnd(e.src, e.source, IN), pipeEnd(e.dst, e.target, OUT), "pipe", e.name, pipeDetail(e), false, e.id);
	}
	// Ordinary recipes use route item indices rather than transport recipe IDs.
	for (const group of tr.bulk) {
		if (group.source !== stage || group.via !== "独立管道") continue;
		const devices = Array.from(gasByDevice);
		for (const recipe of db.routes.items) {
			if (recipe.to !== stage) continue;
			for (const output of recipe.outputs) {
				if (!group.items.includes(output.item)) continue;
				const fluid = db.routes.items[output.item];
				const device =
					stage === ELECTRO_STAGE
						? devices.find(([id]) => id.endsWith("-2号"))?.[0]
						: devices.find(([, gas]) => !gas || gas.replace(/气$/, "") === fluid.name.replace(/气$/, ""))?.[0];
				if (!device) continue;
				const detail = `${recipe.name} ×${formatCount(recipe.batch)} → ${fluid.name} ${formatCount(output.n)} L · 独立储罐`;
				add(device, OUT + RECOVERY_NAME, "pipe", fluid.name, detail, false, fluid.id);
			}
		}
	}

	const edges: GraphEdge[] = Array.from(merged.values(), ({ src, dst, kind, labels, details }) => {
		let label = labels.join("、");
		if (src === "interface" && kind === "item") {
			// A single recipient takes everything the upstream card allows. Only splits need filter labels.
			if (interfaceTargets.size === 1) label = "";
		} else if (labels.length > 2 && !(src === "subnet" && kind === "subnet")) {
			label = `${labels[0].split(/等| · /)[0]}等 ${labels.length} 组`;
		}
		return { src, dst, kind, label, detail: details.join("\n") };
	});

	const used = new Set(edges.flatMap(e => [e.src, e.dst]));
	const duties = new Map<string, { tasks: string[]; extras: string[] }>();
	const localMap = new Map<string, GraphNode>();
	for (const n of raw.nodes) {
		if (isExternal(n)) continue;
		const ids = localIds(n);
		const isDevice = ids[0] !== n.id;
		for (const id of ids) {
			if (!used.has(id) && n.id !== stage) continue;
			let node = localMap.get(id);
			if (!node) {
				node = isDevice
					? { id, title: id, sub: "", role: "machine", refs: [], urls: [], row: 0, col: 0 }
					: {
							id,
							title: n.title,
							sub: n.sub,
							extra: n.extra,
							role: n.kind === "hub" ? "hub" : n.kind === "machine" ? "machine" : "store",
							stage,
							url: n.url,
							row: 0,
							col: 0
						};
				localMap.set(id, node);
			}
			if (!isDevice) continue;
			const duty = duties.get(id) ?? { tasks: [], extras: [] };
			duties.set(id, duty);
			if (n.ref) {
				node.refs?.push(n.ref);
				if (n.url) node.urls?.push(n.url);
				duty.tasks.push(n.title);
				duty.extras.push(n.extra ?? "");
			} else {
				node.general = true;
				duty.tasks.unshift(gasByDevice.get(id) ?? `常规 · ${db.stages[stage]?.hint ?? stage}`);
				duty.extras.unshift(n.extra ?? "");
			}
		}
	}
	for (const [id, duty] of duties) {
		const node = localMap.get(id);
		if (!node) continue;
		node.sub = duty.tasks.length <= 2 ? duty.tasks.join(" ＋ ") : `${duty.tasks[0]} 等 ${duty.tasks.length} 道工序`;
		node.extra = duty.tasks.length === 1 ? duty.extras[0] || undefined : `${duty.tasks.length} 道工序 · 点选看分批用料`;
		if (node.general && parallel) {
			node.sub = `${parallel.length} 台并行 · ${duty.tasks.length} 道工序`;
			node.extra = duty.tasks.length > 1 ? "常规与复用 · 点选查看" : node.extra;
		}
		node.loops = loops.get(id);
	}
	const local = Array.from(localMap.values()).sort((x, y) => Number(y.id === "interface") - Number(x.id === "interface"));

	const boundary = (id: string): GraphNode => {
		const incoming = id.startsWith(IN);
		const peer = peers.get(id);
		const name = peer?.name ?? id.slice(incoming ? IN.length : OUT.length);
		const base = { id, title: name, row: 0, col: 0 };
		if (name === HUB_NAME)
			return {
				...base,
				role: "hub",
				sub: incoming ? "主网分拣与供料" : readItems?.length ? "只读口 · 按需供料" : "回主网 · 互斥分流",
				url: incoming ? "home" : `cards/${stage}`
			};
		if (name === EXTERNAL_NAME) return { ...base, role: "source", sub: "独立供料", url: `supply/环节/${stage}` };
		if (name === RECOVERY_NAME) return { ...base, role: "store", sub: "分罐回收余量", url: `links/回收/${stage}` };
		if (name === STOCK_STAGE) return { ...base, role: "store", sub: "终产物入库", url: `unit/${STOCK_STAGE}` };
		if (name === "投料缓冲箱") return { ...base, role: "source", sub: "统一投料入口", url: "home" };
		if (peer?.host)
			return {
				...base,
				role: "port",
				sub: incoming ? "流体专管 · 来源" : "流体专管 · 去向",
				url: `unit/${peer.host}`,
				stage: peer.host
			};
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

	const subnet = localMap.get("subnet");
	const cols = subnet ? 5 : local.length <= 2 ? 3 : 4;
	if (subnet) {
		// Reserve the left column for the inlet, the shared subnet and the return to main.
		local.splice(local.indexOf(subnet), 1);
		local.splice(Math.min(cols, local.length), 0, subnet);
	}
	let row = 0;
	const nodes: GraphNode[] = [];
	for (const group of [top, local, bottom]) {
		for (const [i, n] of group.entries()) {
			n.row = row + Math.floor(i / cols);
			n.col = i % cols;
			nodes.push(n);
		}
		row += Math.ceil(group.length / cols);
	}
	return { nodes, edges, cols, card: { w: parallel ? 228 : 192, h: 70 } };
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
const RETURN_PITCH = 48;
const RETURN_HEIGHT = 34;

/** Keep inspector picks and drawn returns in sync without renumbering inter-machine wires. */
export function graphEdgesWithLoops(model: GraphModel): GraphEdge[] {
	const edges = [...model.edges];
	for (const node of model.nodes) {
		for (const loop of node.loops ?? []) {
			if (loop.kind === "pipe") edges.push({ ...loop, src: node.id, dst: node.id });
		}
	}
	return edges;
}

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
	port: string;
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
	const cardW = options.cardW ?? model.card?.w ?? 164;
	const cardH = options.cardH ?? model.card?.h ?? 58;
	const cols = model.cols;
	const rows = Math.max(0, ...model.nodes.map(n => n.row)) + 1;
	const byId = new Map(model.nodes.map(n => [n.id, n]));
	const isBar = (n: GraphNode) => (n.span ?? 1) > 1;

	// A return owns a slot on the right face, before the neighbouring vertical tracks.
	const returns = graphEdgesWithLoops(model).slice(model.edges.length);
	const returnCounts = new Map<string, number>();
	const returnWidth = Array<number>(cols + 1).fill(0);
	const rowHeight = Array<number>(rows).fill(cardH);
	for (const loop of returns) {
		const n = byId.get(loop.src) as GraphNode;
		const count = (returnCounts.get(n.id) ?? 0) + 1;
		returnCounts.set(n.id, count);
		returnWidth[n.col + 1] = Math.max(returnWidth[n.col + 1], 98, loop.label.length * 14 + 44);
		rowHeight[n.row] = Math.max(rowHeight[n.row], count * RETURN_PITCH + 4);
	}

	const outDeg = new Map<string, number>();
	const inDeg = new Map<string, number>();
	for (const e of model.edges) {
		outDeg.set(`${e.kind}|${e.src}`, (outDeg.get(`${e.kind}|${e.src}`) ?? 0) + 1);
		inDeg.set(`${e.kind}|${e.dst}`, (inDeg.get(`${e.kind}|${e.dst}`) ?? 0) + 1);
	}

	const routes: Route[] = [];
	// Ports are keyed by wire kind; further routes between the same two cards get a port of their own.
	const outKinds = new Map<string, string[]>();
	const inKinds = new Map<string, string[]>();
	const twins = new Map<string, number>();
	const sidePairs = new Map<string, number[]>();
	const note = (map: Map<string, string[]>, id: string, kind: string) => {
		const list = map.get(id) ?? [];
		if (!list.includes(kind)) list.push(kind);
		map.set(id, list);
	};

	model.edges.forEach((edge, index) => {
		const s = byId.get(edge.src);
		const t = byId.get(edge.dst);
		if (!s || !t || s === t) return;
		const fanIn = (inDeg.get(`${edge.kind}|${edge.dst}`) ?? 0) > (outDeg.get(`${edge.kind}|${edge.src}`) ?? 0);
		const pair = `${edge.src}|${edge.dst}|${edge.kind}`;
		const twin = twins.get(pair) ?? 0;
		twins.set(pair, twin + 1);
		// Do not let different pipes share even a short terminal stub. The top SVG hit target
		// would otherwise steal clicks from all other materials on the same track.
		const port = edge.kind === "pipe" ? `pipe#${index}` : twin ? `${edge.kind}#${twin}` : edge.kind;
		const net = fanIn ? `${port}|d|${edge.dst}` : `${port}|s|${edge.src}`;
		if (!isBar(s) && !isBar(t) && s.row === t.row && Math.abs(s.col - t.col) === 1 && !returnCounts.has(s.col < t.col ? s.id : t.id)) {
			const key = [s.id, t.id].sort().join("|");
			sidePairs.set(key, [...(sidePairs.get(key) ?? []), index]);
			routes.push({ edge, index, net, port, straight: true, v: 0 });
			return;
		}
		note(outKinds, s.id, port);
		note(inKinds, t.id, port);
		let v: number;
		if (isBar(s)) v = t.col;
		else if (isBar(t)) v = s.col + 1;
		else if (fanIn) v = t.col < s.col ? s.col : s.col + 1;
		else v = s.col < t.col ? t.col : t.col + 1;
		routes.push({ edge, index, net, port, v, h1: isBar(s) ? undefined : s.row + 1, h2: isBar(t) ? undefined : t.row });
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
		x += returnWidth[c];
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
			y += rowHeight[r];
		}
	}
	const height = y;

	const nodes: LaidNode[] = model.nodes.map(n => {
		const span = n.span ?? 1;
		// A bus bar also covers the channels on both sides so that every drop starts under it.
		const left = span > 1 ? vX[n.col] : colX[n.col];
		const right = span > 1 ? vX[n.col + span] + vWidth[n.col + span] : colX[n.col] + cardW;
		return { ...n, x: left, y: rowY[n.row], w: right - left, h: rowHeight[n.row] };
	});
	const laid = new Map(nodes.map(n => [n.id, n]));

	const portX = (n: LaidNode, kinds: string[] | undefined, kind: string) => {
		const list = kinds ?? [kind];
		const i = Math.max(list.indexOf(kind), 0);
		const gap = Math.min(PORT_GAP, (n.w - 24) / Math.max(list.length - 1, 1));
		return Math.round(n.x + n.w / 2 + (i - (list.length - 1) / 2) * gap);
	};
	const upperY = (k: number, net: string) => hY[k] + H_PAD_TOP + (upperTracks[k].of.get(net) ?? 0) * TRACK;
	const lowerY = (k: number, net: string) => hY[k] + H_PAD_TOP + upperTracks[k].count * TRACK + H_MID + (lowerTracks[k].of.get(net) ?? 0) * TRACK;
	const trackX = (k: number, net: string) => vX[k] + V_PAD + (verticalTracks[k].of.get(net) ?? 0) * TRACK;

	const headDown = (px: number, py: number) => `${px - HEAD_HALF},${py - HEAD_LEN} ${px + HEAD_HALF},${py - HEAD_LEN} ${px},${py}`;
	const headUp = (px: number, py: number) => `${px - HEAD_HALF},${py + HEAD_LEN} ${px + HEAD_HALF},${py + HEAD_LEN} ${px},${py}`;
	const headRight = (px: number, py: number) => `${px - HEAD_LEN},${py - HEAD_HALF} ${px - HEAD_LEN},${py + HEAD_HALF} ${px},${py}`;
	const headLeft = (px: number, py: number) => `${px + HEAD_LEN},${py - HEAD_HALF} ${px + HEAD_LEN},${py + HEAD_HALF} ${px},${py}`;

	const edges: LaidEdge[] = [];
	const segments: { edge: LaidEdge; horizontal: boolean; fixed: number; lo: number; hi: number }[] = [];
	for (const r of routes) {
		const s = laid.get(r.edge.src) as LaidNode;
		const t = laid.get(r.edge.dst) as LaidNode;
		const points: [number, number][] = [];
		const heads: string[] = [];

		if (r.straight) {
			const group = sidePairs.get([s.id, t.id].sort().join("|")) ?? [r.index];
			const gap = Math.min(12, (s.h - 16) / Math.max(group.length - 1, 1));
			const py = Math.round(s.y + s.h / 2 + (group.indexOf(r.index) - (group.length - 1) / 2) * gap);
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
				const sx = portX(s, outKinds.get(s.id), r.port);
				const y1 = upperY(r.h1, r.net);
				points.push([sx, sy], [sx, y1], [vx, y1]);
				if (r.edge.both) heads.push(headUp(sx, sy));
			} else {
				points.push([vx, sy]);
				if (r.edge.both) heads.push(headUp(vx, sy));
			}
			if (r.h2 != null) {
				const tx = portX(t, inKinds.get(t.id), r.port);
				const y2 = lowerY(r.h2, r.net);
				points.push([vx, y2], [tx, y2], [tx, t.y]);
				heads.push(headDown(tx, t.y));
			} else {
				points.push([vx, t.y]);
				heads.push(headDown(vx, t.y));
			}
		}

		// Drop zero-length hops before measuring the runs available for labels.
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
		const d = path.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");
		const edge = { ...r.edge, index: r.index, d, heads, lx: path[0][0], ly: path[0][1] };
		edges.push(edge);
		for (let i = 1; i < path.length; i++) {
			const a = path[i - 1];
			const b = path[i];
			const horizontal = a[1] === b[1];
			const axis = horizontal ? 0 : 1;
			segments.push({ edge, horizontal, fixed: a[1 - axis], lo: Math.min(a[axis], b[axis]), hi: Math.max(a[axis], b[axis]) });
		}
	}

	// Keep label centres on clickable strokes, clear of perpendicular hit targets.
	const best = new Map<LaidEdge, number>();
	for (const { edge, horizontal, fixed, lo, hi } of segments) {
		const cuts = segments
			.filter(s => s.edge !== edge && s.horizontal !== horizontal && s.lo <= fixed && fixed <= s.hi && s.fixed > lo && s.fixed < hi)
			.map(s => s.fixed)
			.sort((a, b) => a - b);
		let start = lo;
		for (const end of [...cuts, hi]) {
			if (end - start > (best.get(edge) ?? 0)) {
				best.set(edge, end - start);
				const mid = (start + end) / 2;
				edge.lx = horizontal ? mid : fixed;
				edge.ly = horizontal ? fixed : mid;
			}
			start = end;
		}
	}
	// Each U leaves the machine at the top, then returns through its own lower port.
	const nextSlot = new Map<string, number>();
	returns.forEach((edge, i) => {
		const n = laid.get(edge.src) as LaidNode;
		const slot = nextSlot.get(n.id) ?? 0;
		nextSlot.set(n.id, slot + 1);
		const count = returnCounts.get(n.id) ?? 1;
		const cy = Math.round(n.y + n.h / 2 + (slot - (count - 1) / 2) * RETURN_PITCH);
		const left = n.x + n.w;
		const right = left + returnWidth[n.col + 1];
		const top = cy - RETURN_HEIGHT / 2;
		const bottom = cy + RETURN_HEIGHT / 2;
		edges.push({
			...edge,
			index: model.edges.length + i,
			d: `M${left} ${top} L${right} ${top} L${right} ${bottom} L${left + HEAD_LEN - 2} ${bottom}`,
			heads: [headLeft(left, bottom)],
			lx: (left + right) / 2,
			ly: top,
			bend: { x: left + HEAD_LEN, y: top + 4, w: right - left - 2 * HEAD_LEN, h: RETURN_HEIGHT - 8 }
		});
	});
	edges.sort((a, b) => a.index - b.index);
	return { w: width, h: height, nodes, edges };
}
