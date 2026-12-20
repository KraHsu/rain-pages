export interface RecipeSetup {
	machine: string;
	meta?: number | string;
	circuit?: number | null;
	tool?: string;
	mode?: string;
	note?: string;
	heat?: number;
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
}

export interface RouteEdge {
	from: string;
	to: string;
	count: number;
	rawCount: number;
	examples: string[];
}

export interface RawOreEntry {
	name: string;
	tag: string;
	id: string;
	item: number;
	path: string[];
	paths: string[][];
}

export interface RouteItemInput {
	item: number;
	n: number;
}

export interface RouteItemOutput {
	item: number;
	n: number;
	chance: number;
	tank?: boolean;
	continuation?: string;
}

export interface RouteItem {
	name: string;
	tag?: string;
	id: string;
	to: string;
	batch: number;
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

export interface SupplyData {
	name: string;
	materials: SupplyMaterial[];
	nodes: Record<string, SupplyNode>;
	edges: SupplyEdge[];
	modes: Record<string, string>;
	stages: string[];
}

export interface TopologyData {
	lanes: string[][];
	stages: Record<string, StageInfo>;
	routes: {
		stats?: Record<string, number>;
		edges: RouteEdge[];
		raw: RawOreEntry[];
		items: Record<number, RouteItem> | RouteItem[];
		lookup: number[];
	};
	mono: RareEarthFlow;
	bast: RareEarthFlow;
	ps: PsData;
	supply: SupplyData;
}

export type ViewTab = "home" | "unit" | "supply" | "ore" | "cards";

export const MONO_STAGE = "独居石处理";
export const BAST_STAGE = "氟碳镧铈矿处理";
export const PS_STAGE = "过硫酸钠浸洗";
export const HUB_NAME = "分拣主网";
export const PS_REAGENT_PATH = `unit/${PS_STAGE}/药剂自补`;

export const LANE_TITLES = ["初碎与洗矿", "专项处理", "分选与精制", "库存与出口"];

export const TABS: { key: ViewTab; label: string; icon: `${string}--${string}` }[] = [
	{ key: "home", label: "环节总图", icon: "lucide--network" },
	{ key: "unit", label: "环节流向", icon: "lucide--git-branch" },
	{ key: "supply", label: "外部网络", icon: "lucide--waypoints" },
	{ key: "ore", label: "矿物追踪", icon: "lucide--search" },
	{ key: "cards", label: "矿典卡", icon: "lucide--filter" }
];

export const SAMPLE_ORE_SUFFIXES = [
	"Monazite",
	"Bastnasite",
	"Redstone",
	"Galena",
	"Sphalerite",
	"Lepidolite",
	"Uranium",
	"Thorium",
	"Pitchblende",
	"Uraninite",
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
			主线: "独居石原泥浆直接溶解。每批用 1,000 L 泥浆、10,000 L 普通水和 1 份硝石粉。",
			副产回收: "主线的副产分别回收。铕精炼可选，未启用时保留三氧化二铕粉。",
			药剂与回用: "氯化铵在铈回收支路内循环。硝酸铵溶液单独补给，氯气优先用回收产物。"
		},
		elements: [
			["钐残渣", "钐、钆", "主线/提取钐和钆"],
			["二氧化铈", "铈", "副产回收/铈回收"]
		],
		other: BAST_STAGE
	},
	[BAST_STAGE]: {
		raw: "rawOreBastnasite",
		end: "钕粉、镧粉、钬粉、铽粉、钐粉、钆粉、铈粉",
		desc: {
			主线: "氟碳镧铈矿稀土泥浆先裂解、调理，再溶解。每 1,000 L 调理泥浆配 10,000 L 普通水和 1 份硝石粉。",
			元素分离: "钕精矿分出钕和镧。钐精矿先取钬，再分出铽、钐和钆。铈从主线分出的二氧化铈单独回收。",
			药剂与回用: "每批悬液补 550 L 丙酮。钙首批投 4 份，随后全量回用。氟气与盐酸优先回用，不足外补。"
		},
		elements: [
			["钕精矿", "钕、镧", "元素分离/钕镧分流"],
			["钐精矿", "钬、铽、钐、钆", "元素分离/提取钬"],
			["二氧化铈", "铈", "元素分离/铈回收"]
		],
		other: MONO_STAGE
	}
};

export const DOWNLOAD_FILES: { file: string; label: string; ext: string; openNewTab?: boolean }[] = [
	{ file: "/works/luv-ae/overview.html", label: "简明网络总览", ext: "HTML", openNewTab: true },
	{ file: "/works/luv-ae/filters.txt", label: "矿典规则", ext: "TXT" },
	{ file: "/works/luv-ae/routes.csv", label: "粗矿路线", ext: "CSV" },
	{ file: "/works/luv-ae/process-settings.csv", label: "工序、机器与编程电路", ext: "CSV" },
	{ file: "/works/luv-ae/supply.csv", label: "外部网络补料清单", ext: "CSV" },
	{ file: "/works/luv-ae/monazite.csv", label: "独居石物料流向", ext: "CSV" },
	{ file: "/works/luv-ae/bastnasite.csv", label: "氟碳镧铈矿物料流向", ext: "CSV" }
];

export function formatCount(n: number): string {
	return Number(n).toLocaleString("en-US");
}

export function formatPriority(v: string | number): string {
	const num = Number(v);
	return num > 0 ? `+${num}` : String(v);
}

export function formatCircuit(setup?: RecipeSetup): string {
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
	const base = `${io.name}${io.fluid ? ` ${formatCount(io.qty)} L` : ` ×${formatCount(io.qty)}`}`;
	return io.chance < 10000 ? `${base}（${io.chance / 100}%）` : base;
}

export function getRareSection(step: RareEarthStep, flow: RareEarthFlow): string {
	if (step.section) return step.section;
	if (flow.main.includes(step.line)) return "主线";
	if (step.group.includes("回用") || step.group.includes("补给") || step.task === "电解氯甲烷") return "药剂与回用";
	return "副产回收";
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
	if (v === "ps") {
		v = "unit";
		p1 = PS_STAGE;
		p2 = "药剂自补";
	}

	const validTabs: ViewTab[] = ["home", "unit", "supply", "ore", "cards"];
	const view: ViewTab = validTabs.includes(v as ViewTab) ? (v as ViewTab) : "home";
	return { view, param1: p1, param2: p2, param3: p3, param4: p4 };
}
