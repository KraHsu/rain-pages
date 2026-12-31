export interface RecipeSetup {
	machine: string;
	meta?: number | string;
	circuit?: number | null;
	circuitHint?: string;
	tool?: string;
	mode?: string;
	note?: string;
	heat?: number;
	eut?: number;
	minEnergy?: string;
	recEnergy?: string;
	fluidHatches?: string;
	pipeTier?: string;
}

export interface StageInfo {
	name: string;
	hint: string;
	note: string;
	priority: string | number;
	rule?: string;
	method: string;
	samples: string[];
	setup?: RecipeSetup;
	network: StageNetwork;
}

export interface ReactorPlan {
	device: string;
	controller: number | null;
	groups: {
		paint: "红色" | "蓝色" | "无色";
		bus?: string;
		circuit?: number;
		items?: string[];
		fluids: string[];
		tasks: number[];
		optional?: boolean;
	}[];
	notes: string[];
}

export interface SubnetCellSpec {
	label: string;
	size?: string;
	equalDistribution?: boolean;
	items: string[];
	note?: string;
}

export interface SubnetGateSpec {
	item: string;
	threshold: number;
	target?: string;
	device?: string;
	note?: string;
}

export interface StageNetwork {
	reactors?: ReactorPlan[];
	parallel?: string[];
	gases?: string[];
	readItems?: string[];
	itemSubnet?: {
		incoming: string[];
		internal: string[];
		outgoing: string[];
		cells?: SubnetCellSpec[];
		gate?: SubnetGateSpec;
		channels: number;
		terminalChannels?: number;
		mainChannels: number;
		controller?: string;
		standalone?: string;
		note?: string;
	};
	subnet: string;
	machine: string;
	port: string;
	note: string;
	subnetChannels?: string;
	mainChannels?: number;
	storage?: string;
	split?: Record<string, string[]>;
}

export interface RouteEdge {
	from: string;
	to: string;
	count: number;
	rawCount?: number;
	examples: string[];
}

export interface RawOreEntry {
	name: string;
	tag: string;
	id: string;
	item: number;
	path: string[];
	paths: string[][];
	note?: string;
}

export interface RouteItemInput {
	item: number;
	n: number;
}

export interface RouteItemOutput {
	item: number;
	n: number;
	chance: number;
	tank?: boolean | string;
	continuation?: string;
}

export interface RouteItem {
	name: string;
	tag?: string;
	id: string;
	to: string;
	batch: number;
	note?: string;
	continuation?: string;
	inputs: RouteItemInput[];
	outputs: RouteItemOutput[];
}

export interface RareEarthIO {
	id: string;
	name: string;
	qty: number;
	chance: number;
	fluid: boolean;
	hint?: string;
	sources?: number[];
	targets?: number[];
}

export interface RareEarthStep {
	line: number;
	group: string;
	task: string;
	seq?: number;
	mode?: string;
	section?: string;
	note?: string;
	inputs: RareEarthIO[];
	outputs: RareEarthIO[];
	setup?: RecipeSetup;
}

export interface RareEarthGroup {
	name: string;
	lines: number[];
}

export interface RareEarthFlow {
	groups: RareEarthGroup[];
	main: number[];
	steps: RareEarthStep[];
}

export interface PsStep {
	line: number;
	task: string;
	inputs: RareEarthIO[];
	outputs: RareEarthIO[];
	setup: RecipeSetup;
}

export interface PsData {
	steps: PsStep[];
	net: Record<string, number>;
	prime: number;
}

export interface SupplyMaterial {
	id: string;
	name: string;
	form: "固体" | "液体" | "气体" | string;
}

export interface SupplyNode {
	stage: string;
	task: string;
	line: number | null;
	section: string;
	group: string;
	url: string;
}

export interface SupplyEdge {
	from: string;
	to: string;
	target: string;
	id: string;
	name: string;
	form: string;
	task: string;
	line: number | null;
	section: string;
	group: string;
	url: string;
	qty: number;
	mode: string;
	note?: string;
}

export interface SupplyPriming {
	name: string;
	id: string;
	fluid: boolean;
	stage: string;
	device: string;
	ref?: string;
	qty: string;
	note: string;
}

export interface SupplyData {
	name: string;
	materials: SupplyMaterial[];
	nodes: Record<string, SupplyNode>;
	edges: SupplyEdge[];
	modes: Record<string, string>;
	stages: string[];
	priming?: SupplyPriming[];
}

export interface TransportNode {
	stage: string;
	host: string;
	line: number;
	task: string;
	machine: string;
	url: string;
	seq: number;
	device: string;
	deviceNo: number | string;
}

/** One material hop between two machines, stages or stores. `source` / `target` are the stages that physically host both ends. */
export interface TransportEdge {
	consumer?: string;
	consumerRef?: string;
	bus?: number;
	src: string;
	dst: string;
	source: string;
	target: string;
	name: string;
	id: string;
	qty: number;
	demand?: number;
	chance: number;
	fluid: boolean;
	via: string;
	roll?: number;
	note?: string;
	recover?: boolean;
	mode?: string;
}

export interface TransportRule {
	stage: string;
	rule: string;
	priority: number;
	items: string[];
}

export interface TransportBulk {
	source: string;
	target: string;
	items: number[];
	via: string;
}

export interface TransportData {
	nodes: Record<string, TransportNode>;
	edges: TransportEdge[];
	rules: TransportRule[];
	feeds: TransportEdge[];
	pipes: TransportEdge[];
	bulk: TransportBulk[];
}

export interface RawGraphNode {
	id: string;
	title: string;
	sub: string;
	kind: string;
	url?: string;
	extra?: string;
	host?: string;
	ref?: string;
}

export interface RawGraphEdge {
	src: string;
	dst: string;
	label: string;
	kind: string;
	detail: string;
	both?: boolean;
}

export interface RawGraph {
	nodes: RawGraphNode[];
	edges: RawGraphEdge[];
}

export type GraphsData = Record<string, RawGraph>;

export interface TopologyData {
	lanes: string[][];
	stages: Record<string, StageInfo>;
	routes: {
		stats?: Record<string, number>;
		edges: RouteEdge[];
		raw: RawOreEntry[];
		items: RouteItem[];
		lookup: number[];
		aliases?: Record<string, string[]>;
	};
	mono: RareEarthFlow;
	bast: RareEarthFlow;
	ps: PsData;
	indium: { steps: RareEarthStep[] };
	supply: SupplyData;
	transport: TransportData;
}

export type ViewTab = "home" | "unit" | "links" | "supply" | "ore" | "cards" | "guide";

export const MONO_STAGE = "独居石处理";
export const BAST_STAGE = "氟碳镧铈矿处理";
export const PS_STAGE = "过硫酸钠浸洗";
export const HUB_NAME = "分拣主网";
export const INDIUM_STAGE = "特殊处理";
export const ELECTRO_STAGE = "电解";
export const STOCK_STAGE = "成品归仓";
export const EXTERNAL_NAME = "外部网络";
export const RECOVERY_NAME = "流体回收";
export const PS_REAGENT_PATH = `unit/${PS_STAGE}/药剂自补`;

/** Replace GTNH custom PUA glyph U+E90A (Flerovium) with standard CJK 鈇 for web display. */
export function displayName(text: string): string {
	return text.includes("\uE90A") ? text.replaceAll("\uE90A", "鈇") : text;
}

/** Rank a normalized query without treating legacy display names as item identifiers. */
export function itemSearchScore(routes: TopologyData["routes"], item: Pick<RouteItem, "name" | "id" | "tag">, query: string): number {
	const q = displayName(query);
	const rawName = item.name.toLowerCase();
	const name = displayName(rawName);
	const id = item.id.toLowerCase();
	const tag = item.tag?.toLowerCase();
	if (rawName === query || name === q || id === query || tag === query) return 3;
	let partial = rawName.includes(query) || name.includes(q) || id.includes(query) || tag?.includes(query);
	for (const alias of routes.aliases?.[item.id] ?? []) {
		const rawOld = alias.toLowerCase();
		const old = displayName(rawOld);
		if (rawOld === query || old === q) return 2;
		partial ||= rawOld.includes(query) || old.includes(q);
	}
	return partial ? 1 : 0;
}

/** Recipe endpoints describe the consumers. Show the physical AE hops between them. */
export function subnetPath(db: TopologyData, e: TransportEdge | TransportBulk): string | undefined {
	if (e.via === "子网物品" && db.stages[e.source]?.network.itemSubnet) return "AE 子网周转";
	if (e.via !== "主网分拣") return;
	if (db.stages[e.source]?.network.itemSubnet) return "子网 → 主网";
	if (db.stages[e.target]?.network.itemSubnet) return "主网 → 子网";
}

export const LANE_TITLES = ["初碎与洗矿", "专项处理", "分选与精制", "库存与出口"];

export const TABS: { key: ViewTab; label: string; icon: `${string}--${string}` }[] = [
	{ key: "home", label: "环节总图", icon: "lucide--network" },
	{ key: "unit", label: "环节子图", icon: "lucide--git-branch" },
	{ key: "links", label: "物料连线", icon: "lucide--cable" },
	{ key: "supply", label: "外部网络", icon: "lucide--waypoints" },
	{ key: "ore", label: "矿物追踪", icon: "lucide--search" },
	{ key: "cards", label: "矿典过滤卡", icon: "lucide--filter" },
	{ key: "guide", label: "搭建教程", icon: "lucide--hammer" }
];

export const SAMPLE_ORE_SUFFIXES = [
	"Monazite",
	"Bastnasite",
	"Redstone",
	"Galena",
	"Sphalerite",
	"Lepidolite",
	"RareEarthI",
	"RareEarthIII",
	"Pyrochlore",
	"RedZircon",
	"Iron",
	"Nickel",
	"Tin",
	"Cassiterite",
	"DeepIron",
	"Barite",
	"Plutonium",
	"Cerite",
	"Xenotime",
	"AgarditeCd",
	"Perroudite",
	"Fluorcaphite",
	"Quartzite",
	"Amethyst",
	"Uranium",
	"Thorium",
	"Pitchblende",
	"Uraninite",
	"Tantalite",
	"Diamond"
];

export interface RareLineMeta {
	raw: string;
	end: string;
	desc: Record<string, string>;
	elements: [string, string, string][];
	other: string;
}

export const RARE_LINES: Record<string, RareLineMeta> = {
	[MONO_STAGE]: {
		raw: "rawOreMonazite",
		end: "钐粉、钆粉",
		desc: {
			主线: "溶解罐使用 09 号电路。每批用 9,000 L 独居石稀土浊溶液、90,000 L 水和 9 份硝石粉，直接产出整粉和 99,000 L 稀释独居石稀土泥浆。",
			副产回收: "主线的副产分别回收。铕精炼可选，未启用时保留氧化铕（III）粉。",
			药剂与回用:
				"氯化铵首充 6,000 L 后在 2 号釜同机闭环（无需外部拉取）；硝酸铵溶液在 1 号釜自产并分路供过硫酸钠浸洗；氯、氢等通用流体由外部网络常供，电解副产直排流体回收。"
		},
		elements: [
			["钐沉淀粉", "钐、钆", "主线/提取钐和钆"],
			["二氧化铈粉", "铈", "副产回收/铈回收"]
		],
		other: BAST_STAGE
	},
	[BAST_STAGE]: {
		raw: "rawOreBastnasite",
		end: "钕粉、镧粉、钬粉、铽粉、钐粉、钆粉（铈粉并入独居石线）",
		desc: {
			主线: "硝酸煮解借用独居石-煮解池-1号，原泥浆专管送入本线裂化、调制与定比溶解；每 1,000 L 调制氟碳镧铈泥浆配 10,000 L 水和 1 份硝石粉。过筛、盐酸浸洗与离心分铈均跨线借用全站共用设备，分出的二氧化铈粉经主网并入独居石既有铈回收线。",
			元素分离:
				"副粉离心-1号分出钕稀土精粉与钐稀土精粉：钕稀土精粉经大化反-2号与电解-2号分出钕和镧；钐稀土精粉先于高炉-2号取钬，再经大化反-2号、电解-2号与筛矿-1号分出铽、钐和钆。",
			药剂与回用:
				"本线仅保留氟硅酸钠（320 L）与钙粉（4 份入成品归仓）首充闭环（氯化铵闭环并入独居石线）；氢氟酸与氟硅酸于大化反-1号同机回流，剩余氢氟酸经 64k 缓冲罐（≥32,000 L 放行）送电解-2号，硝酸铵粉由单方块化学脱水机 III（0 频道）产出，其余通用流体统一由外部网络常供、副产直排流体回收。"
		},
		elements: [
			["钕稀土精粉", "钕、镧", "元素分离/钕镧分流"],
			["钐稀土精粉", "钬、铽、钐、钆", "元素分离/提取钬"],
			["二氧化铈粉", "铈（并入独居石线）", `unit/${MONO_STAGE}/副产回收/铈回收`]
		],
		other: MONO_STAGE
	}
};

export const DOWNLOAD_FILES: { file: string; label: string; ext: string; openNewTab?: boolean }[] = [
	{ file: "/works/luv-ae/overview.html", label: "简明网络总览", ext: "HTML", openNewTab: true },
	{ file: "/works/luv-ae/retrofit.md", label: "LuV 矿处施工与验收手册", ext: "MD" },
	{ file: "/works/luv-ae/filters.txt", label: "矿典过滤卡与分区白名单", ext: "TXT" },
	{ file: "/works/luv-ae/item-names.csv", label: "支线物品名对照（简体中文）", ext: "CSV" },
	{ file: "/works/luv-ae/fluid-pipes.csv", label: "流体接线与单批用量", ext: "CSV" },
	{ file: "/works/luv-ae/transport.csv", label: "物品与流体连线", ext: "CSV" },
	{ file: "/works/luv-ae/routes.csv", label: "粗矿路线", ext: "CSV" },
	{ file: "/works/luv-ae/process-settings.csv", label: "工序、机器与编程电路", ext: "CSV" },
	{ file: "/works/luv-ae/supply.csv", label: "外部网络补料清单", ext: "CSV" },
	{ file: "/works/luv-ae/monazite.csv", label: "独居石物料流向", ext: "CSV" },
	{ file: "/works/luv-ae/bastnasite.csv", label: "氟碳镧铈矿物料流向", ext: "CSV" }
];

export function formatCount(n: number): string {
	return Number(n).toLocaleString("en-US");
}

/** v2 sorts by mutually exclusive rules, so a stage is described by how it matches rather than by a priority number. */
export function matchLabel(stage: Pick<StageInfo, "rule" | "samples">): string {
	if (stage.rule && stage.samples.length) return "矿典互斥 + 白名单";
	return stage.rule ? "矿典互斥" : stage.samples.length ? "实物白名单" : "源端缓冲";
}

export const LINK_MODES = [
	{ key: "管道", title: "跨环节管道" },
	{ key: "物品", title: "跨环节物品" },
	{ key: "环节内", title: "环节内部" },
	{ key: "外供", title: "外部补料" },
	{ key: "回收", title: "成品与回收" },
	{ key: "全部", title: "全部" }
] as const;

/** Transport node key of a recipe line, e.g. `mono:51330`. */
export function transportRef(stage: string, line: number | string): string {
	const prefix = stage === MONO_STAGE ? "mono" : stage === BAST_STAGE ? "bast" : stage === PS_STAGE ? "ps" : "indium";
	return `${prefix}:${line}`;
}

export function formatQty(fluid: boolean, n: number | undefined): string {
	if (n == null) return "";
	return fluid ? `${formatCount(n)} L` : `×${formatCount(n)}`;
}

export function formatChance(chance: number): string {
	return chance < 10000 ? ` · ${chance / 100}%` : "";
}

/** Deep-link directly to the physical host blueprint and recipe tab for a transport node key. */
export function deviceUrl(db: TopologyData, key: string): string {
	const node = db.transport.nodes[key];
	return node ? `unit/${node.host}/工序/${key}` : endpointUrl(db, key);
}

/** Where a transport endpoint (machine key, stage or store name) lives in the app. */
export function endpointUrl(db: TopologyData, key: string): string {
	const node = db.transport.nodes[key];
	if (node) return node.host !== node.stage ? `unit/${node.host}/工序/${key}` : node.url;
	if (db.stages[key]) return `unit/${key}`;
	if (key === HUB_NAME) return "home";
	if (key === EXTERNAL_NAME) return "supply";
	return "";
}

export function formatCircuit(setup?: RecipeSetup): string {
	if (setup?.circuitHint) return setup.circuitHint;
	if (!setup || setup.circuit == null) return "电路留空";
	return `电路 ${String(setup.circuit).padStart(2, "0")} 号`;
}

export function getSetupHints(setup?: RecipeSetup): string[] {
	if (!setup) return [];
	return [setup.mode, setup.tool, setup.heat ? `≥ ${formatCount(setup.heat)} K` : ""].filter((v): v is string => Boolean(v));
}

export function formatDose(edge: Pick<SupplyEdge, "qty" | "form">): string {
	return `${formatCount(edge.qty)}${edge.form === "固体" ? " 份" : " L"}`;
}

export function formatIoAmount(io: Pick<RareEarthIO, "name" | "qty" | "fluid" | "chance">): string {
	const base = `${displayName(io.name)}${io.fluid ? ` ${formatCount(io.qty)} L` : ` ×${formatCount(io.qty)}`}`;
	return io.chance < 10000 ? `${base}（${io.chance / 100}%）` : base;
}

export function getRareSection(step: RareEarthStep, flow: RareEarthFlow): string {
	if (step.section) return step.section;
	if (flow.main.includes(step.line)) return "主线";
	if (step.group.includes("回用") || step.group.includes("补给") || step.task === "电解氯甲烷") return "药剂与回用";
	return "副产回收";
}

export interface OreYieldEntry {
	item: number;
	id: string;
	name: string;
	tag?: string;
	to: string;
	qty: number;
	fluid: boolean;
	continuation?: string;
}

/**
 * Expected terminal outputs for `amount` units of a starting item in `routes.items`.
 * Walks every non-cyclic recipe step (including multi-pass stages like `副粉离心`),
 * scaling each output by `qty / batch * n * (chance / 10000)`.
 * Stops at terminal items, fluid/tank outputs, and rare-earth special-line handoffs.
 */
export function calculateOreYield(routes: TopologyData["routes"], startItem: number, amount = 100): OreYieldEntry[] {
	const items = routes.items;
	const root = items[startItem];
	if (!root?.outputs.length || amount <= 0) return [];

	const totals = new Map<string, OreYieldEntry>();
	const addYield = (itemIndex: number, qty: number, fluid: boolean, continuation?: string) => {
		const target = items[itemIndex];
		if (!target || qty <= 0) return;
		const key = `${itemIndex}|${continuation ?? ""}`;
		const hit = totals.get(key);
		if (hit) hit.qty += qty;
		else
			totals.set(key, {
				item: itemIndex,
				id: target.id,
				name: target.name,
				tag: target.tag,
				to: target.to,
				qty,
				fluid,
				continuation
			});
	};

	const walk = (itemId: number, qty: number, stack: Set<number>) => {
		const item = items[itemId];
		if (!item || qty <= 0) return;
		if (!item.outputs.length || stack.has(itemId)) {
			addYield(itemId, qty, item.id.startsWith("fluid:"));
			return;
		}
		const batches = qty / (item.batch || 1);
		const stopAtRare = Boolean(RARE_LINES[item.to]);
		const nextStack = new Set(stack);
		nextStack.add(itemId);
		for (const out of item.outputs) {
			const outItem = items[out.item];
			if (!outItem) continue;
			const outQty = batches * out.n * (out.chance / 10000);
			if (outQty <= 0) continue;
			const isFluid = Boolean(out.tank) || outItem.id.startsWith("fluid:");
			if (out.continuation || isFluid || !outItem.outputs.length || stopAtRare) {
				addYield(out.item, outQty, isFluid, out.continuation);
			} else {
				walk(out.item, outQty, nextStack);
			}
		}
	};

	walk(startItem, amount, new Set());
	return Array.from(totals.values())
		.map(entry => ({ ...entry, qty: Math.round(entry.qty * 10000) / 10000 }))
		.sort((a, b) => Number(Boolean(a.continuation)) - Number(Boolean(b.continuation)) || Number(a.fluid) - Number(b.fluid) || b.qty - a.qty);
}

/** Format an expected yield quantity cleanly (integers stay exact; fractions round to at most 2 decimals). */
export function formatYieldQty(n: number): string {
	const rounded = Math.round(n * 100) / 100;
	if (Number.isInteger(rounded)) return formatCount(rounded);
	return rounded.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export interface ParsedRoute {
	view: ViewTab;
	param1: string;
	param2: string;
	param3: string;
	param4: string;
}

export function parseHash(rawHash: string): ParsedRoute {
	const cleaned = decodeURIComponent(rawHash.replace(/^#/, ""));
	const parts = cleaned ? cleaned.split("/") : [];
	let [v = "", p1 = "", p2 = "", p3 = "", p4 = ""] = parts;

	if (v === "flow") v = "unit";
	// Old dissolution and packing bookmarks now point to the whole-dust route.
	if (v === "unit" && p1 === MONO_STAGE) {
		if (p4 === "26093") p4 = "26094";
		if (p4 === "155981") p4 = "84969";
		if (p4 === "157101") p4 = "22981";
	}
	if (v === "unit" && p1 === BAST_STAGE) {
		if (p4 === "51493") p4 = "57391";
		if (p2 === "工序" && p3 === "bast:51493") p3 = "bast:57391";
		if (p2 === "元素分离" && p3 === "铈回收") {
			p1 = MONO_STAGE;
			p2 = "副产回收";
		}
	}
	if (v === "ps") {
		v = "unit";
		p1 = PS_STAGE;
		p2 = "药剂自补";
	}
	if ((v === "unit" || v === "cards") && p1 === "氟石氢洗") p1 = "酸氢浸洗";
	if (v === "supply" && p1 === "环节" && p2 === "氟石氢洗") p2 = "酸氢浸洗";

	const validTabs: ViewTab[] = ["home", "unit", "links", "supply", "ore", "cards", "guide"];
	const view: ViewTab = validTabs.includes(v as ViewTab) ? (v as ViewTab) : "home";
	return { view, param1: p1, param2: p2, param3: p3, param4: p4 };
}
