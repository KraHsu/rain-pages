/** The build guide: seven steps that follow the construction and acceptance manual (retrofit.md, GTNH 2.9.0). */
import type { Scene } from "./luv-ae-3d.ts";
import {
	bufferScene,
	crateScene,
	hubScene,
	indiumScene,
	overviewScene,
	reagentScene,
	stageModuleScene,
	stageRigs,
	subnetScene,
	type DeviceRig
} from "./luv-ae-scenes.ts";
import {
	BAST_STAGE,
	ELECTRO_STAGE,
	INDIUM_STAGE,
	MONO_STAGE,
	PS_REAGENT_PATH,
	PS_STAGE,
	STOCK_STAGE,
	type GraphsData,
	type TopologyData
} from "./luv-ae.ts";

export interface GuideContext {
	db: TopologyData;
	graphs: GraphsData;
	/** Machines of the step's own stages. */
	rigs: DeviceRig[];
}

export interface GuideLink {
	label: string;
	hash: string;
}

export interface GuideTask {
	/** Saved in the reader's browser. Never reuse or rename one. */
	id: string;
	text: string;
	detail?: string;
	link?: GuideLink;
}

export interface GuidePart {
	icon: string;
	name: string;
	qty: string;
	note?: string;
}

export interface GuideStep {
	id: string;
	title: string;
	goal: string;
	stages: string[];
	/** Section of retrofit.md the step is taken from. */
	manual: string;
	scenes: { id: string; label: string; caption: string; build: (ctx: GuideContext) => Scene }[];
	tasks: GuideTask[];
	parts: GuidePart[];
	/** Stages whose ore dictionary rule is entered in this step. */
	rules: string[];
	links: GuideLink[];
	/** Shows the partition table of this stage's subnet. */
	subnet?: string;
}

const METAL: Record<
	"iface" | "bus" | "drive" | "cell" | "emitter" | "ctrl" | "fiber" | "ore" | "equal" | "pull" | "stock" | "out" | "term",
	{ icon: string; name: string }
> = {
	iface: { icon: "me_interface", name: "ME接口" },
	bus: { icon: "i_storage_bus", name: "ME存储总线" },
	drive: { icon: "me_drive", name: "ME驱动器" },
	cell: { icon: "i_cell16k", name: "16k-ME存储元件" },
	emitter: { icon: "i_emitter", name: "ME标准发信器" },
	ctrl: { icon: "me_controller", name: "ME控制器" },
	fiber: { icon: "i_fiber", name: "石英纤维" },
	ore: { icon: "i_card_ore", name: "矿典过滤卡" },
	equal: { icon: "i_card_equal", name: "均等分配卡（Equal Distribution Card）" },
	pull: { icon: "o_me_in", name: "进阶存储输入总线（ME）（GT 2711）" },
	stock: { icon: "o_me_in", name: "存储输入总线（ME）（GT 2718）" },
	out: { icon: "o_me_out", name: "输出总线（ME）（GT 2710）" },
	term: { icon: "i_terminal", name: "ME终端" }
};
const part = (key: keyof typeof METAL, qty: string, note?: string): GuidePart => ({ ...METAL[key], qty, note });

export const GUIDE_STEPS: GuideStep[] = [
	{
		id: "hub",
		title: "主网与投料底座",
		goal: "搭好只负责路由的分拣主网、投料缓冲箱和成品归仓。主网不挂任何 ME驱动器。",
		stages: ["异常检查", STOCK_STAGE, "垃圾桶"],
		manual: "第 1.1、1.3、2.4 节",
		scenes: [
			{
				id: "hub",
				label: "主网底座",
				caption:
					"3 个致密面各走各的：左侧回送，右侧分拣与投料，上方取料。右边三组是每个环节都要重复的桥接：主网只写 ME存储总线贴子网空白 ME接口。",
				build: () => hubScene()
			}
		],
		tasks: [
			{
				id: "hub-controller",
				text: "放主网 ME控制器，引出 3 个致密面",
				detail: "面 1 分拣、只读与投料 22 频道（含垃圾桶直连 1 频道与脱水 1 频道），面 2 取料 11 频道，面 3 回送 20 频道，共 53 频道。最低可用 2 个致密面。",
				link: { label: "看总图", hash: "home" }
			},
			{ id: "hub-nodrive", text: "确认主网上没有 ME驱动器和通用存储元件" },
			{
				id: "hub-feed",
				text: "放投料缓冲箱，用装红石卡的 ME输入总线接主网",
				detail: "箱体旁接红石比较器。格满率 ≥ 50% 时亮灯，并切断矿机与投料 ME输入总线。",
				link: { label: "看异常检查", hash: "unit/异常检查" }
			},
			{
				id: "hub-bridge",
				text: "预留各环节的只写 ME存储总线与空白 ME接口",
				detail: "优先级统一为 0。接口配置槽留空。两网线缆分开走线，子网只用石英纤维取电。"
			},
			{
				id: "hub-stock",
				text: "成品归仓：抽屉控制器接 11 只锁定抽屉，优先级 +10",
				detail: "单独存 11 种只读试剂，钙粉至少留 16 份。",
				link: { label: "看成品归仓", hash: "unit/成品归仓" }
			},
			{ id: "hub-stone", text: "成品归仓：量子箱或超级箱单收石头粉，优先级 +20" },
			{
				id: "hub-read",
				text: "成品归仓装只读 ME存储总线，精确填入 11 种试剂",
				detail: "子网侧空白 ME接口，接口外贴主网侧 ME存储总线。关闭模糊与反相。"
			},
			{
				id: "hub-card",
				text: "写入成品归仓的矿典过滤卡",
				detail: "接收成品粉、宝石（排除石英岩与五档紫水晶晶体送末段粉碎）、锭（含热锭）与粒；已排除 70 种中间粉/二次离心粉/电解粉/脱水粉/销毁粉及全部虚恩（Runite）系列物品（保留含杂氯化镧粉，晶质铀矿粉保留归仓供合成特种陶瓷粉）。改卡前先断开这只 ME存储总线，否则表达式为空的瞬间会匹配全部物品。",
				link: { label: "核对规则", hash: "cards/成品归仓" }
			},
			{
				id: "hub-whitelist",
				text: "成品归仓写入口加挂第 2 只只写 ME存储总线（3 件实物白名单）",
				detail: "末影粉末、火成岩、星尘无矿典标签，矿典过滤卡无法匹配；同贴成品归仓空白写入口 ME接口，优先级 0，精确选这 3 件直接入库。",
				link: { label: "核对白名单", hash: "cards/成品归仓" }
			},
			{
				id: "hub-trash",
				text: "垃圾桶：单只主网只写 ME存储总线直贴垃圾桶（优先级 0，销毁 10 种粉与虚恩全系）",
				detail: "使用 ExtraUtilities 垃圾桶（或物质聚合器）直接接主网，免子网、免 ME接口，仅占主网 1 频道；销毁金红石粉、钛铁矿粉、钇砷铜矿（Nd）粉、溴硫铋矿（Br）粉、黑铝钙石粉、冰晶石（F）粉、镍铬矿粉、镧石（Ce）粉、氟石（F）粉、重晶石（Ra）粉及全部虚恩（Runite）系列 17 件物品。",
				link: { label: "核对规则", hash: "cards/垃圾桶" }
			}
		],
		parts: [
			part("ctrl", "1 组", "3 个致密面，96 频道"),
			{ icon: "ae_dense_main", name: "ME致密智能线缆", qty: "按距离", note: "主干。普通支线每条不超过 8 频道" },
			{ icon: "i_import_bus", name: "ME输入总线", qty: "1", note: "装红石卡，接投料缓冲箱" },
			{ icon: "mc_comparator_on", name: "红石比较器", qty: "1", note: "贴投料缓冲箱" },
			{ icon: "mc_redstone_lamp_on", name: "红石灯", qty: "1", note: "满箱报警" },
			{ icon: "p_redstone_core_on", name: "绝缘红石导管", qty: "按距离", note: "停料信号" },
			part("term", "1", "维护用"),
			part("iface", "3", "外部补库与复投 1 个，成品归仓写入口与只读口各 1 个"),
			part("bus", "4", "成品归仓：只写 2 只（矿典过滤卡 + 3 件实物白名单），只读 1 只；垃圾桶：只写 1 只"),
			part("ore", "2", "成品归仓 1 张，垃圾桶 1 张"),
			{ icon: "drawer_controller", name: "抽屉控制器", qty: "1" },
			{ icon: "drawer", name: "锁定抽屉", qty: "11", note: "每种试剂 1 只" },
			{ icon: "o_qchest", name: "量子箱或超级箱", qty: "1", note: "单收石头粉" },
			{ icon: "o_schest", name: "垃圾桶", qty: "1", note: "直贴主网只写总线，销毁 10 种无用粉与虚恩全系" }
		],
		rules: [STOCK_STAGE, "垃圾桶"],
		links: [
			{ label: "环节总图", hash: "home" },
			{ label: "外部补料", hash: "supply" },
			{ label: "全部过滤卡", hash: "cards" }
		]
	},
	{
		id: "main",
		title: "常规加工主链",
		goal: "按粉碎、水洗、热离心、末段粉碎、副粉离心的顺序逐个搭环节，再补筛矿、油砂和气冰。",
		stages: ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", "副粉离心", "筛矿", "油砂处理", "气冰提取"],
		manual: "第 1.2、2.1、2.3、3.2 节",
		scenes: [
			{
				id: "module",
				label: "标准环节模块",
				caption:
					"以初段粉碎为例：主网 → 只写 ME存储总线 → 空白 ME接口 → 子网 → 机器 → GT 2710 → 主网。其余环节照抄，再按清单换机器和总线数量。",
				build: ({ rigs }) => stageModuleScene(rigs[0], "初段粉碎")
			}
		],
		tasks: [
			{
				id: "main-macerate",
				text: "搭初段粉碎，1 台工业粉碎机",
				detail: "能源仓最低 1× IV，推荐 1× LuV。用高级机械方块搭 2 级结构，才会启用副产。",
				link: { label: "看子图", hash: "unit/初段粉碎" }
			},
			{
				id: "main-wash",
				text: "搭蒸馏水洗，3 台工业洗矿厂并机",
				detail: "只接蒸馏水，每台单独一根晶化合金末影流体导管。",
				link: { label: "看子图", hash: "unit/蒸馏水洗" }
			},
			{
				id: "main-thermal",
				text: "搭热力离心，3 台工业热力精炼厂并机",
				detail: "1.1 号加 1 只手动 GT 2718，只选磷酸钍精粉。能源仓最低 1× HV。",
				link: { label: "看子图", hash: "unit/热力离心" }
			},
			{
				id: "main-final",
				text: "搭末段粉碎，1 台工业粉碎机",
				detail: "同时接离心矿、直达洗净矿（红石/沥青铀/晶质铀/钽铁矿/镍等，其中镍磨洗磨离产铂金属粉）、16 种磨磨离粉碎矿（深渊铁、钚-239、稀土（I/III）与 12 种稀土世界特产矿石，跳过水洗与热离直磨含杂粉送副粉离心；稀土（II）保持水洗）以及石英岩与五档紫水晶筛矿晶体（回本机磨成粉归仓）。",
				link: { label: "看子图", hash: "unit/末段粉碎" }
			},
			{
				id: "main-centrifuge",
				text: "搭副粉离心，子网装 2 台 ME驱动器，手动 GT 2718 选 5 种粉（能源仓 ≥ 1× LuV）",
				detail: "12 张 16k 元件可存 756 种，匹配 674 种粉。手动 GT 2718 选饱和独居石稀土粉、氧化铪-氧化锆混合物粉、沥青铀矿（×5/批，二次离心产晶质铀矿粉；晶质铀矿粉留成品归仓供特种陶瓷粉，切勿加入）、氧化铈稀土氧化物粉（氟碳离心分铈）与深渊铁粉（×4/批，30,720 EU/t LuV 离心产铁粉 ×3 + 三元金属粉 ×1，故本机最低须装 1× LuV 能源仓）。另接氟碳悬浊液输入仓；3 只输出仓分别锁定氦-3、氯甲烷与稀释丙酮（须 ≥ MV 32k 防 24 并行爆发）。",
				link: { label: "看子图", hash: "unit/副粉离心" }
			},
			{
				id: "main-sift",
				text: "搭筛矿，2 台工业筛选机各加 1 只手动 GT 2718",
				detail: "1 号选酸性独居石粉、钐沉淀粉，并兼接稀释独居石稀土泥浆与稀释氟碳镧铈泥浆（加 1 只锁定输出仓送过滤氟碳镧铈泥浆至氟碳-高炉-1号，共 9/19 仓）。2 号选中和独居石稀土滤渣粉、中和铀滤渣粉。",
				link: { label: "看子图", hash: "unit/筛矿" }
			},
			{
				id: "main-oilsand",
				text: "搭油砂处理，只收粗油砂矿石",
				detail: "重油输出仓锁定，20 并行时推荐 HV 64,000 L。",
				link: { label: "看子图", hash: "unit/油砂处理" }
			},
			{
				id: "main-ice",
				text: "搭气冰提取，7 只锁定抽屉各喂 1 台进阶流体提取机 II",
				detail: "7 条物品导管互不相连，7 种气体分罐收集。",
				link: { label: "看子图", hash: "unit/气冰提取" }
			},
			{
				id: "main-buses",
				text: "每只 GT 2710 关闭缓存模式、开启检查模式",
				detail: "手持螺丝刀 Shift + 右键开启检查模式。控制器同时开启虚空保护（防溢出）。"
			},
			{ id: "main-emitter", text: "初段粉碎的 ME标准发信器接停料线", detail: "1 台粉碎机的产量远超 3 台洗矿厂，必须能限流。" }
		],
		parts: [
			part("iface", "8", "每个环节 1 个进料口"),
			part("bus", "9", "主网只写 8 只，气冰抽屉控制器 1 只"),
			part("ore", "8"),
			part("pull", "10–11", "粉碎 1、水洗 3、热离心 3、末粉 1、副粉 1、筛矿 1–2"),
			part("stock", "5", "热离心 1.1 号、副粉、筛矿 1/2 号、油砂各 1"),
			part("out", "12", "粉碎 1、水洗 3、热离心 3、末粉 1、副粉 1、筛矿 2、油砂 1"),
			part("drive", "8", "副粉离心 2 台，其余 6 个环节各 1 台"),
			part("cell", "39–41", "粉碎 6、水洗 6、热离心 6、末粉 6、副粉 12、筛矿 2–3、油砂 1–2"),
			part("emitter", "6", "油砂与气冰不需要"),
			part("term", "7", "气冰不需要"),
			part("fiber", "每个子网 1 段"),
			{ icon: "drawer_controller", name: "抽屉控制器", qty: "1", note: "气冰提取" },
			{ icon: "drawer", name: "锁定抽屉", qty: "7", note: "7 种粗气冰各 1 只" }
		],
		rules: ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", "副粉离心", "筛矿", "油砂处理", "气冰提取"],
		links: [
			{ label: "追踪一种粗矿", hash: "ore" },
			{ label: "主网物品连线", hash: "links/全部/蒸馏水洗" }
		]
	},
	{
		id: "reagent",
		title: "过硫酸钠药剂自补",
		goal: "用 2 台电解机和 2 台大化反自产过硫酸钠：氧 100% 内部自供，中和水首充 36,000 L 后闭环循环，副产氢直排流体回收。",
		stages: [PS_STAGE, "酸氢浸洗"],
		manual: "第 2.4、3.2、3.3、6.1 节",
		scenes: [
			{
				id: "loop",
				label: "药剂循环",
				caption:
					"从左到右：制氧、制酸、中和、制药、浸洗。电解制氧的氧 100% 内供制酸，中和水首充 36,000 L 后回流 1 号釜；前方是流体回收（氢），两路副产氢直排入库。",
				build: ({ rigs }) => reagentScene(rigs)
			}
		],
		tasks: [
			{
				id: "ps-bath",
				text: "搭 1 台工业化学浸洗机",
				detail: "GT 2711 收 5 种矿（锑、铁、钍、石英岩、辉锑矿，其中铁 70% 副产镍粉），另加 1 只手动 GT 2718 选独居石稀土滤渣粉。过硫酸钠与硝酸铵溶液分仓。",
				link: { label: "看子图", hash: "unit/过硫酸钠浸洗" }
			},
			{
				id: "ps-r1",
				text: "大化反 1 号设 07 号电路，主网 GT 2718 选硫粉",
				detail: "推荐在主网 GT 2718 虚拟电路格按 Shift + 左键设 07 号（或控制器格放实体编程电路）。电解机 1 号为纯流体无总线，须在控制器物品格放实体 01 号编程电路（或另挂不接线的 GT 70 设虚拟电路），氧 100% 自供大化反 1 号；氧输入仓 ≥ MV 32,000 L，水输入仓与硫酸输出仓 ≥ LV 16,000 L。"
			},
			{
				id: "ps-r2",
				text: "大化反 2 号设 09 号电路，主网 GT 2718 选氢氧化钠粉",
				detail: "在主网 GT 2718 虚拟电路格设 09 号（或控制器格放实体编程电路）。不要误选盐，会破坏中和回水。硫酸氢钠粉用物品导管直送电解机 2 号，不占频道。"
			},
			{
				id: "ps-water",
				text: "制酸—中和回路一次性首充 36,000 L 水，接好中和回水管",
				detail: "仅需首充即可内部闭环循环，不接外部常供水管（与电解制氧外供水独立）。",
				link: { label: "逐步看配方", hash: PS_REAGENT_PATH }
			},
			{
				id: "ps-hydrogen",
				text: "两台电解机的副产氢全部直排流体回收（氢）",
				detail: "每产 1,000 L 过硫酸钠副产 14,000 L 氢；取消中转储氢罐，不跨环节接酸氢浸洗。"
			},
			{
				id: "ps-hydro",
				text: "搭酸氢浸洗，氢、氢氯酸与氢氟酸均从外部网络常供分仓直拉",
				detail: "手动 GT 2718 选粉碎的氟石（F）矿石、洗净的锂云母矿石、铀滤渣粉与氟碳镧铈稀土氧化物粉（四组配方零冲突，子网 16k 元件须做 4 项精确分区并插均等分配卡）。氟碳线盐酸浸洗直接复用现有氢氯酸仓（0 新增流体仓，共 8/14 仓）。氢与氢氯酸 24 并行均需 24k/批，推荐 MV 32k/HV 64k 仓与高流量导管。",
				link: { label: "看子图", hash: "unit/酸氢浸洗" }
			}
		],
		parts: [
			part("iface", "2", "两个环节各 1 个进料口"),
			part("bus", "2", "主网只写"),
			part("ore", "2"),
			part("pull", "1", "浸洗机收 4 种矿"),
			part("stock", "4", "子网 2 只，主网 2 只（硫粉、氢氧化钠粉）"),
			part("out", "2", "两台浸洗机各 1 只"),
			part("drive", "2"),
			part("cell", "3–4"),
			part("equal", "1", "酸氢浸洗 16k 元件 4 项分区"),
			part("emitter", "2"),
			{ icon: "p_item_core", name: "物品导管", qty: "1 条", note: "硫酸氢钠粉直连" }
		],
		rules: [PS_STAGE, "酸氢浸洗"],
		links: [
			{ label: "药剂自补子图", hash: PS_REAGENT_PATH },
			{ label: "外部补料", hash: `supply/环节/${PS_STAGE}` }
		]
	},
	{
		id: "monazite",
		title: "独居石 ME 子网与分色电路",
		goal: "建 1 个独立子网接 8 台多方块，做好 3 张分区元件、大化反分色和溶解罐 10∶1 联锁。",
		stages: [MONO_STAGE],
		manual: "第 4 节",
		scenes: [
			{
				id: "subnet",
				label: "独立子网",
				caption: "两网只在两处相接：左边进料，右边回送。ME驱动器里是 3 张分区元件，发信器的红石线去溶解罐。",
				build: ({ db }) => subnetScene(db, MONO_STAGE)
			}
		],
		tasks: [
			{
				id: "mono-net",
				text: "放 1 台子网 ME控制器，1 个致密面拆成至少 3 条支线",
				detail: "18 核心频道，含终端 19。例如 8 + 7 + 4。只用石英纤维从主网取电。"
			},
			{ id: "mono-bridge", text: "接好进料与回送两处桥接", detail: "进料优先级 0，复用独居石矿典过滤卡。回送优先级 +10，精确选满 10 种。" },
			{
				id: "mono-cells",
				text: "在元件工作台给 3 张元件做分区",
				detail: "元件 2、3 各装 1 张均等分配卡。子网里不留未分区元件。",
				link: { label: "看分区", hash: `cards/${MONO_STAGE}` }
			},
			{
				id: "mono-machines",
				text: "搭 8 台多方块，各装 1 只子网 GT 2710",
				detail: "另装 6 只子网 GT 2718 和 4 只主网 GT 2718。煮解池 1 号（9/19 仓，开启虚空保护、不锁单配方）同时跨挂 1 只氟碳子网 GT 2718（粉碎的氟碳镧铈矿矿石）与 1 只锁定氟碳原泥浆输出仓，二氧化硅粉走独居石 GT 2710 回主网归仓。点下方设备看每台的仓室。",
				link: { label: "看子图", hash: `unit/${MONO_STAGE}` }
			},
			{
				id: "mono-magnet",
				text: "磁通量效应监视器装电磁铁支架和钢制电磁铁",
				detail: "切到电磁离析模式，关闭批处理模式。能源仓最低 1× EV，推荐 1× LuV。"
			},
			{
				id: "mono-paint",
				text: "大化反 1 号按红、蓝、无色分组，控制器电路位留空",
				detail: "红组 14 号，蓝组 12 号。用喷漆罐（Red）与喷漆罐（Blue）右键仓口。喷错用溶剂喷罐。",
				link: { label: "看接线", hash: `unit/${MONO_STAGE}/接线/1` }
			},
			{
				id: "mono-r2",
				text: "大化反 2 号设 01 号电路，氨、氢氯酸、氯化铵三条同机闭环各自接管",
				detail: "回制氯化铵与沉淀草酸铈均需 01 号电路（氯化二氧化铈与氧化铕转化兼容 01 号），推荐在无色子网 GT 2718 虚拟电路格按 Shift + 左键设 01 号（免手搓实体电路，对纯流体回制氯化铵同样生效），或在控制器格放实体编程电路（01 号）。三条回流不共管，全站仅此 1 处一次性首充 6,000 L 氯化铵并同机闭环，统一接收独居石与氟碳两路经主网送来的二氧化铈粉；氢从外部网络常供直拉，启铕精炼时向成品归仓首充 1 份铕粉。",
				link: { label: "看接线", hash: `unit/${MONO_STAGE}/接线/2` }
			},
			{
				id: "mono-ratio",
				text: "溶解罐设 09 号电路，装 EV + MV 水仓和 LV 泥浆仓",
				detail: "推荐在主网 GT 2718（硝石粉）虚拟电路格设 09 号（或控制器格放实体编程电路）。160,000∶16,000，正好 10∶1。每仓贴 1 块反向流体探测覆盖板，阈值 128,000 / 32,000 / 16,000 L。"
			},
			{
				id: "mono-gate",
				text: "三块探测覆盖板与发信器并联到机器控制覆盖板",
				detail: "硫酸独居石粉 ≥ 128 时暂停溶解。机器控制覆盖板设为反向、安全模式。不要加设备活跃探测覆盖板。"
			},
			{
				id: "mono-shared",
				text: "搅拌机与高炉关闭输入分离；大化反 2 号双总线保持无色",
				detail: "工业搅拌机与工业高炉同时有子网和主网 GT 2718，须关闭输入分离并关闭单配方锁定；大化反无输入分离开关，保持两只总线无色即默认合料。"
			},
			{
				id: "mono-co",
				text: "高炉一氧化碳输出仓装顶层（≥ LV 16,000 L），氯改从外部网络常供直拉",
				detail: "氯输入仓装底层，由外部网络常供直拉（不再跨环节接电解机 2 号）。"
			},
			{ id: "mono-start", text: "先跑蓝组攒够 1,800 L 硝酸铵溶液，再开红组", detail: "缓冲罐余量 < 2,000 L 时暂停红仓抽液，优先供浸洗机。" }
		],
		parts: [
			part("ctrl", "1", "1 个致密面"),
			part("iface", "2", "子网进料 1 个，主网回送 1 个"),
			part("bus", "2", "主网进料 1 只，子网回送 1 只"),
			part("ore", "1"),
			part("drive", "1"),
			part("cell", "3", "全部分区"),
			part("equal", "2", "元件 2、3"),
			part("emitter", "1"),
			part("stock", "10", "子网 6 只，主网 4 只"),
			part("out", "8"),
			{ icon: "o_item_in", name: "输入总线（ULV）（GT 70）", qty: "1", note: "蓝组 12 号电路专用" },
			{ icon: "o_magnet", name: "电磁铁支架（GT 359）", qty: "1", note: "配钢制电磁铁" },
			{ icon: "o_fluiddetector", name: "流体探测覆盖板", qty: "3", note: "反向，精确升数" },
			{ icon: "o_controller", name: "机器控制覆盖板", qty: "1" }
		],
		rules: [MONO_STAGE],
		links: [
			{ label: "分步工序", hash: `unit/${MONO_STAGE}/主线` },
			{ label: "全部连线", hash: `links/全部/${MONO_STAGE}` },
			{ label: "外部补料", hash: `supply/环节/${MONO_STAGE}` }
		],
		subnet: MONO_STAGE
	},
	{
		id: "bastnasite",
		title: "氟碳镧铈矿子网",
		goal: "B2+ 精简架构：仅搭 10 台本地设备（8 多方块 + 2 单方块）接入 1 个单致密面独立子网，其余 11 道工序跨线复用独居石、酸氢浸洗、筛矿、副粉离心与电解 2 号；通用流体统一外网常供进、流体回收出。",
		stages: [BAST_STAGE],
		manual: "第 5 节",
		scenes: [
			{
				id: "subnet",
				label: "独立子网",
				caption:
					"接法与独居石相同，仅需 1 个致密面（16 核心 / 17 含终端）。ME驱动器里是 3 张分区元件，发信器的红石线去单方块化学脱水机 III-1号。",
				build: ({ db }) => subnetScene(db, BAST_STAGE)
			},
			{
				id: "buffers",
				label: "氢氟酸缓冲罐与门控",
				caption:
					"氢氟酸缓冲罐（≥ 64,000 L）：无条件优先回流氟碳-大化反-1号（氟化钐精矿与合成氟硅酸），余量 ≥ 32,000 L 时放行送电解-2号的供液管/泵（严禁门控电解-2号控制器）。",
				build: () => bufferScene()
			}
		],
		tasks: [
			{
				id: "bast-net",
				text: "放 1 台子网 ME控制器，引出 1 个致密面",
				detail: "16 核心频道，含终端 17（32 频道容量、余 15 频道），拆成 2–3 条普通支线。含 6 只子网 GT 2718（含跨挂独居石-煮解池-1号 1 只）、6 只子网 GT 2710、4 项基础件与终端；只用石英纤维从主网取电。"
			},
			{
				id: "bast-bridge",
				text: "接好进料与回送两处桥接",
				detail: "进料优先级 0，复用氟碳矿典过滤卡（收粉碎矿及 4 种跨线回流粉）。回送优先级 +10，精确选满 8 种外送粉（脉石粉、氟碳镧铈稀土氧化物粉、氧化铈稀土氧化物粉、氯化镧粉、氧化钕粉、钬粉、硝酸铽粉、钐沉淀粉）。"
			},
			{
				id: "bast-cells",
				text: "在元件工作台给 3 张元件做分区",
				detail: "元件 1 收粉碎矿，元件 2 独占本地硝酸铵粉，元件 3 装均等分配卡分存 9 种回流与内部粉；子网不留未分区盘。",
				link: { label: "看分区", hash: `cards/${BAST_STAGE}` }
			},
			{
				id: "bast-front",
				text: "搭前段 4 台本地多方块：石油裂化机 1 号、溶解罐 1 号、高炉 1 号、搅拌机 1 号",
				detail: "硝酸煮解复用独居石-煮解池-1号（跨挂氟碳子网 2718），筛出杂质复用筛矿-1号，盐酸浸洗复用酸氢浸洗-1号。裂化机（01 号）纯流体无总线须在控制器格放实体编程电路（或无接线 GT 70），蒸汽进中层、原泥浆进一侧、产物对侧出。高炉 1 号合跑 24161/24162（01 号设在子网 2718 虚拟槽，关闭输入分离，推荐 TPV 4500K / HSS-G 5400K 线圈破瓶颈，氟出仓装顶层）。搅拌机 1 号合跑 3 步，必须开启输入分离（离线 GT 70 设虚拟 06 号 + 子网 2718 设虚拟 07 号，控制器格留空）。",
				link: { label: "看子图", hash: `unit/${BAST_STAGE}` }
			},
			{
				id: "bast-rest",
				text: "搭其余 4 台本地多方块：大化反 1/2 号、高炉 2 号、埃克森美孚化工厂 1 号",
				detail: "大化反 1 号（13/16 仓，开启虚空保护、不锁单配方，子网 2718 设虚拟 01 号，主网 2718 合选生硅粉+盐，氟硅酸钠直连搅拌机 ≤ LV 16k 仓禁设缓冲罐）。大化反 2 号（9/16 仓，全无电路，主网 2718 选铜粉，必须用 GT 2710 防同机自环死锁）。高炉 2 号（白铜线圈，无电路防 L24380 钙炼锭，主网 2718 选钙粉，氟化钙 ≥ LV 16k 送电解-2号）。化工厂 1 号（控制器实体 21 号电路或 GT 70）57 块分级机械方块同步限制全部 5 类仓室等级上限（LV 方块须配 ≤ LV 仓与 2× LV 能源仓）。离心、铈线与 5 步电解全部跨线复用，已取消氢氯合成盐酸。"
			},
			{
				id: "bast-ratio",
				text: "溶解罐装 HV + LV 水仓和 ULV 泥浆仓",
				detail: "80,000∶8,000，正好 10∶1。反向流体探测覆盖板阈值 64,000 / 16,000 / 8,000 L；关闭批处理、开启虚空保护，勿接设备活跃探测覆盖板。"
			},
			{
				id: "bast-shared",
				text: "核对本线输入分离：搅拌机 1 号必须开启；高炉 1/2 号关闭；大化反 1/2 号无此开关",
				detail: "工业搅拌机 1 号靠开启输入分离隔离 06/07 双电路；工业高炉 1/2 号关闭输入分离；大型化学反应釜本身没有输入分离开关，保持总线无色即默认合料。"
			},
			{
				id: "bast-dry",
				text: "放单方块化学脱水机 III（LuV GT 815），实体格放 08 号电路",
				detail: "经济备选 IV 化学脱水机 II（GT 814），0 空单元、0 AE 频道。开启自动弹出经物品导管直入氟碳子网空白 ME接口，子网发信器监测硝酸铵粉 ≥ 256 经机器控制覆盖板暂停本机；副产水直排流体回收。"
			},
			{
				id: "bast-heater",
				text: "放进阶流体加热器 IV（GT 625）加热稀释丙酮",
				detail: "接收来自副粉离心-1号（≥ MV 32k 锁定输出仓）的稀释丙酮，全 LuV 供电备选精英流体加热器（GT 11200）；丙酮产出直排流体回收，0 AE 频道。"
			},
			{
				id: "bast-hf",
				text: "放 ≥ 64,000 L 氢氟酸缓冲罐，仅门控送电解 2 号的供液管/泵",
				detail: "首充氟硅酸钠启动后由大化反 1 号自产闭环，无需外接 HF 管。缓冲罐无条件优先回流大化反 1 号，正向流体探测覆盖板（阈值 ≥ 32,000 L）只门控去往电解 2 号（ULV 8k / LV 16k 进仓）的供液泵或导管，严禁门控电解 2 号控制器。"
			},
			{
				id: "bast-fluids",
				text: "接好 7 条跨线专属流体管，通用流体统一外网常供进、流体回收出",
				detail: "跨线管为：煮解池→裂化机（原泥浆）、溶解罐→筛矿-1（稀释泥浆）、筛矿-1→高炉-1（过滤泥浆）、大化反-2→副粉离心-1（悬浊液）、副粉离心-1→加热器（稀释丙酮）、高炉-2→电解-2（氟化钙）、64k HF 罐→电解-2（余酸门控）。其余通用流体直拉外网常供、副产直排流体回收。"
			},
			{
				id: "bast-prime",
				text: "完成本线一次性首充（首充后内部循环，不接外部常供）",
				detail: "氟硅酸钠 320 L（搅拌机 1 号与大化反 1 号闭环）、钙粉 4 份入成品归仓（高炉 2 号取用、电解 2 号回钙循环）。二氧化铈粉已并入独居石-大化反-2号铈线，全站不再重复首充第 2 份氯化铵。",
				link: { label: "看补料与首充", hash: `supply/环节/${BAST_STAGE}` }
			}
		],
		parts: [
			part("ctrl", "1", "1 个致密面（32 频道，已用 16/17）"),
			part("iface", "2", "子网进料 1 个，主网回送 1 个"),
			part("bus", "2", "主网进料 1 只，子网回送 1 只"),
			part("ore", "1"),
			part("drive", "1"),
			part("cell", "3", "全部分区，元件 2 可用 4k"),
			part("equal", "1", "元件 3（9 种粉均分）"),
			part("emitter", "1", "硝酸铵粉 ≥ 256 停脱水机"),
			part("stock", "10", "子网 6 只（含独居石煮解池跨挂 1 只），主网 4 只"),
			part("out", "6", "溶解罐、高炉 1/2、大化反 1/2、搅拌机 1（脱水机直出接口 0 频道）"),
			{ icon: "o_item_in", name: "输入总线（ULV）（GT 70）", qty: "1", note: "搅拌机 1 号 06 号虚拟电路专用（不接 AE）" },
			{ icon: "o_stank", name: "氢氟酸缓冲罐", qty: "≥ 64,000 L", note: "1 块正向流体探测覆盖板，32,000 L 仅控出液管/泵" },
			{ icon: "o_fluiddetector", name: "流体探测覆盖板", qty: "4", note: "溶解罐 3 块，氢氟酸罐 1 块" },
			{ icon: "o_controller", name: "机器控制覆盖板", qty: "2", note: "溶解罐、化学脱水机 III-1号（严禁装电解 2 号）" }
		],
		rules: [BAST_STAGE],
		links: [
			{ label: "全部连线", hash: `links/全部/${BAST_STAGE}` },
			{ label: "外部补料", hash: `supply/环节/${BAST_STAGE}` }
		],
		subnet: BAST_STAGE
	},
	{
		id: "indium",
		title: "提铟、电解与脱水",
		goal: "特殊处理子网双箱直收方铅矿与闪锌矿提铟；电解 2 号双手动总线承接 30 种待电解粉与 3 种流体；新增脱水环节用真空干燥炉（模式 1 脱水机）分解 9 种稀土世界特产粉。",
		stages: [INDIUM_STAGE, ELECTRO_STAGE, "脱水"],
		manual: "第 2.2、2.3、2.4、3.2 节",
		scenes: [
			{
				id: "chain",
				label: "浸出到电解",
				caption: "大化反 1 号由特殊处理子网双箱供料浸出，2 号主网取铝粉置换出铟粉，铅锌溶液送电解机 1 号。三台之间只有两根流体管。",
				build: ({ db, graphs }) => indiumScene(stageRigs(db, graphs, INDIUM_STAGE), stageRigs(db, graphs, ELECTRO_STAGE))
			},
			{
				id: "crates",
				label: "提铟双箱隔离",
				caption: "特殊处理子网（6 频道免控制器，石英纤维供电）：方铅矿与闪锌矿分箱锁定并各配 80% 报警发信器，直供大化反 1 号子网 GT 2718。",
				build: () => crateScene()
			}
		],
		tasks: [
			{
				id: "in-crates",
				text: "搭特殊处理子网（6 频道免控制器），放 2 只锁定超级箱或量子箱",
				detail: "方铅矿、闪锌矿各 1 只独立防互堵，各贴 1 只单物品白名单的双向 ME存储总线，石英纤维取电。",
				link: { label: "看特殊处理", hash: `unit/${INDIUM_STAGE}` }
			},
			{
				id: "in-alarm",
				text: "特殊处理子网 2 只箱子各配 1 只 ME标准发信器，80% 报警",
				detail: "超量可门控直导基地或热力离心子网，严禁回灌分拣主网。"
			},
			{
				id: "in-r1",
				text: "大化反 1 号设 08 号电路，1 只子网 GT 2718 同时选两种矿",
				detail: "接特殊处理子网，推荐在子网 GT 2718 虚拟电路格按 Shift + 左键设 08 号（或控制器格放实体编程电路）。每批方铅矿 27、闪锌矿 9、硫酸 36,000 L。硫酸输入仓 ≥ HV 64,000 L，铟富集溶液输出仓 ≥ EV 128,000 L。",
				link: { label: "看子图", hash: `unit/${INDIUM_STAGE}` }
			},
			{
				id: "in-r2",
				text: "大化反 2 号设 09 号电路，主网 GT 2718 选铝粉",
				detail: "推荐在主网 GT 2718 虚拟电路格设 09 号（或控制器格放实体编程电路）。每批铝粉 36，铟粉经主网 GT 2710 回主网。铟富集溶液与铅锌溶液两仓都 ≥ EV 128,000 L。"
			},
			{
				id: "in-e1",
				text: "电解机 1 号只接铅锌溶液，固体产物经 GT 2710 回主网",
				detail: "铅锌溶液输入仓 ≥ EV 128,000 L，用晶化合金末影流体导管。",
				link: { label: "看子图", hash: `unit/${ELECTRO_STAGE}` }
			},
			{
				id: "in-e2",
				text: "电解机 2 号装 2 只子网 GT 2718 选满 30 种粉，配 7 只锁定流体输出仓",
				detail: "子网 5 频道免控制器，16k 元件做 30 粉精确分区并插均等分配卡（原 9 粉 + 重晶石粉 + 20 种稀土世界电解粉，含钇砷铜矿（Cd）粉），分 2 只手动 GT 2718（16 + 14 槽）杜绝凑批卡槽。另接氯甲烷（MV 32k）、氟化钙（≥ LV 16k 推 MV 32k）与氢氟酸（ULV 8k / LV 16k，仅管路 ≥ 32k 门控，严禁门控本机控制器）。7 只锁定出仓全部直排流体回收：氧 IV 256k、氢 EV 128k、氯 EV 128k、氟 ≥ HV 64k、氮 ≥ MV 32k、汞 ≥ MV 32k、熔融溴 ≥ MV 32k（16/42 仓位）。关闭单配方锁定；启铕用 1× LuV 或 2× IV，不要装 2× LuV。"
			},
			{
				id: "in-dehyd",
				text: "搭脱水环节：真空干燥炉 1 号（GT 995）用螺丝刀切至模式 1 脱水机",
				detail: "3×5×3 结构（真空机械方块 17 仓位 + 24 块加热线圈，最低白铜），免空单元、固定 4 并行。子网 4 频道免控制器（石英纤维供电）：1×16k 元件做 9 粉精确分区并插均等分配卡 + 1 只手动 GT 2718 选 9 种稀土世界脱水粉（铈硅石/氟碳铈矿/硅铍钇矿（Ce/Y）/硫砷铱/莱普生石/锗铀钇/钛铌铅钠石/钛锆钍；钇砷铜矿（Cd）粉仅有电解配方已归入电解 2 号）。主网 GT 2710 送出固体产物；4 只锁定输出仓（氧 ≥ HV 64k 推 EV 128k、氢 ≥ HV 64k 推 EV 128k、液钠 ≥ MV 32k、氟 ≥ MV 32k）全直排流体回收。",
				link: { label: "看脱水", hash: "unit/脱水" }
			}
		],
		parts: [
			{ icon: "o_schest", name: "超级箱或量子箱", qty: "2", note: "特殊处理 2 只（方铅、闪锌）" },
			part("iface", "3", "特殊处理、电解、脱水各 1 个"),
			part("bus", "5", "主网只写 3 只（特殊处理、电解、脱水），箱子双向 2 只"),
			part("ore", "3", "特殊处理、电解、脱水"),
			part("emitter", "2", "特殊处理 2 只（80% 报警）"),
			part("stock", "5", "主网 1 只（大化反 2 号铝粉），子网 4 只（大化反 1 号、电解 2 号 ×2、脱水 1 号）"),
			part("out", "4", "大化反 2 号、电解 1/2 号、脱水 1 号"),
			part("drive", "2", "电解、脱水各 1 台"),
			part("cell", "2", "电解（30 粉精确分区）、脱水（9 粉精确分区）"),
			part("equal", "2", "电解与脱水 16k 元件均等分配卡各 1"),
			part("fiber", "3 段", "特殊处理、电解、脱水各 1 个子网"),
			{ icon: "p_pink_core", name: "晶化粉红史莱姆末影流体导管", qty: "按距离", note: "铟富集溶液，也可用晶化合金" }
		],
		rules: [INDIUM_STAGE, ELECTRO_STAGE, "脱水"],
		links: [
			{ label: "提铟工序", hash: `unit/${INDIUM_STAGE}` },
			{ label: "电解工序", hash: `unit/${ELECTRO_STAGE}` },
			{ label: "脱水工序", hash: "unit/脱水" }
		]
	},
	{
		id: "commission",
		title: "联调验收与防堵检查",
		goal: "全部总线在线后再开多方块。先小批试投，逐项确认去向，最后放开投矿。",
		stages: [],
		manual: "第 6.2、6.3 节",
		scenes: [
			{
				id: "overview",
				label: "全厂设备",
				caption: "全部设备按总图的四个分区排开，结构为真实大小。间距只为看清设备，不是推荐占地。点一个环节可打开它的子图。",
				build: ({ db, graphs }) => overviewScene(db, graphs)
			}
		],
		tasks: [
			{
				id: "check-channels",
				text: "核对频道：主网 53，独居石 19，氟碳镧铈矿 17，特殊处理 6，电解 5，脱水 4",
				detail: "逐台复核全站 14 台需编程电路设备（氟碳 6、独居石 3、过硫酸钠 3、特殊 2）、1 只垃圾桶只写存储总线与新增脱水 2 频道；子网只经石英纤维取电，没有旁路并网。"
			},
			{
				id: "check-modes",
				text: "核对全部 GT 2710、真空干燥炉模式 1 与控制器开关",
				detail: "GT 2710 关闭缓存模式、开启检查模式。真空干燥炉 1 号用螺丝刀切至模式 1 脱水机。多方块开启虚空保护（防溢出），共用机（煮解池 1 号、大化反 1 号、电解 2 号、脱水 1 号等）关闭单配方锁定；氟碳搅拌机 1 号开启输入分离，工业高炉关闭输入分离；两台溶解罐和磁通量效应监视器关闭批处理模式。"
			},
			{
				id: "check-electro",
				text: "试投电解 30 种粉、脱水 9 种粉与垃圾桶（10 粉 + 虚恩）",
				detail: "电解 2 号抽测原 9 粉 + 重晶石粉 + 稀土世界电解粉（含钇砷铜矿（Cd）粉、溴硫银汞粉、铊盐粉），确认双手动 GT 2718 与 7 只锁定输出仓（氧/氢/氯/氟/氮/汞/熔融溴）直排流体回收；脱水 1 号抽测铈硅石粉、氟碳铈矿粉与莱普生石粉确认模式 1 脱水机输出固体及氧/氢/液钠/氟 4 仓；垃圾桶抽测金红石粉、黑铝钙石粉、氟石（F）粉与粗虚恩矿石确认直接销毁。",
				link: { label: "看电解", hash: `unit/${ELECTRO_STAGE}` }
			},
			{
				id: "check-indium",
				text: "试投方铅矿 27 与闪锌矿 8，确认进入特殊处理双箱且大化反 1 号等待",
				detail: "接好 36,000 L 硫酸，再补 1 份闪锌矿，应完成 1 批。另试投粉碎的深渊铁/钚-239/稀土（I/III）/12 种稀土世界矿（磨磨离；深渊铁粉回流副粉离心 30,720 EU/t 产三元金属粉）、粉碎的铁矿石（过硫酸钠 70% 副产镍粉）、洗净的锂云母矿石（酸氢浸洗产氯化锂粉）、洗净的镍矿石（磨洗磨离产铂金属粉）、洗净的锡矿石与洗净的锡石矿石（筛矿 35% 副产锆粉）及石英岩/紫水晶晶体（末段粉碎磨粉）。"
			},
			{
				id: "check-whitelist",
				text: "试投末影粉末、火成岩、星尘各 1 份，确认直接归入成品归仓",
				detail: "确认成品归仓第 2 只只写 ME存储总线（3 件实物白名单）生效，不留在投料缓冲箱。",
				link: { label: "核对成品归仓", hash: "cards/成品归仓" }
			},
			{
				id: "check-mono",
				text: "独居石子网 10 种外送物各投 1 份，逐项确认去向",
				detail: "再分两次各投二氧化铈粉 3，确认铈循环跑通、磁通量效应监视器正常产出；试投粉碎氟碳矿确认独居石煮解池 1 号正常出氟碳浊液与二氧化硅粉。"
			},
			{
				id: "check-bast",
				text: "氟碳镧铈矿子网 8 种外送物各投 1 份，并核验 6 处跨线复用",
				detail: "脉石粉、钬粉归仓；氟碳镧铈稀土氧化物粉进酸氢浸洗 1 号，氧化铈稀土氧化物粉进副粉离心 1 号（二氧化铈粉并入独居石铈线），氯化镧/氧化钕/硝酸铽粉进电解 2 号，钐沉淀粉进筛矿 1 号。"
			},
			{
				id: "check-gates",
				text: "测试氢氟酸与硝酸铵粉两处门控",
				detail: "氢氟酸 < 32,000 L 时送电解 2 号的 HF 供液管/泵关闭，且电解 2 号其余配方正常运行；硝酸铵粉 ≥ 256 时化学脱水机 III-1号暂停。"
			},
			{ id: "check-oilsand", text: "试投 1 份粗油砂矿石，应只产 2,000 L 重油", detail: "精准采集的油砂矿块应留在投料缓冲箱。" },
			{
				id: "check-pitchblende",
				text: "试投沥青铀矿 5 份，确认回流副粉离心产 3 份晶质铀矿粉并归仓",
				detail: "每批另得 1 份钍粉与 1 份铅粉。晶质铀矿粉应留在成品归仓供合成特种陶瓷粉，不再进入副粉离心。",
				link: { label: "追踪沥青铀矿", hash: "ore/rawOrePitchblende" }
			},
			{ id: "check-alarm", text: "投料缓冲箱装到 50%，确认报警并停止投料" }
		],
		parts: [],
		rules: [],
		links: [
			{ label: "环节总图", hash: "home" },
			{ label: "全部连线", hash: "links" },
			{ label: "外部补料", hash: "supply" }
		]
	}
];

/** Faults worth checking first, from section 6.3. */
export const GUIDE_TROUBLES: { symptom: string; checks: string }[] = [
	{
		symptom: "溶解罐停机并销毁仓内流体",
		checks: "核对三只输入仓档位是否正好 10∶1。流体探测覆盖板要填精确升数，不用 0–15 模拟档。拆掉误装的设备活跃探测覆盖板。"
	},
	{
		symptom: "多方块提示库存总线提取失败",
		checks: "查所属网络的供电与频道，再查成品归仓的只读白名单，最后查试剂是否被基地其他产线抽空。"
	},
	{
		symptom: "子网物品积压不动",
		checks: "先停投矿。不进盘就查驱动器、分区与均等分配卡。进了盘不消耗就查下游选料、输入分离、能源仓与流体仓。留在机器里就查回送总线的频道、优先级与白名单。"
	}
];

export function guideStep(id: string): GuideStep {
	return GUIDE_STEPS.find(s => s.id === id) ?? GUIDE_STEPS[0];
}

/** Step that builds a given stage, for links from the topology back into the guide. */
export function stepOfStage(stage: string): GuideStep | undefined {
	return GUIDE_STEPS.find(s => s.stages.includes(stage));
}

/* ---------- Progress ---------- */

const PROGRESS_KEY = "luv-ae:guide";
const TASK_IDS = new Set(GUIDE_STEPS.flatMap(s => s.tasks.map(t => t.id)));

export function readProgress(): Set<string> {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "[]");
		return new Set(Array.isArray(saved) ? saved.filter((id): id is string => TASK_IDS.has(id)) : []);
	} catch {
		return new Set();
	}
}

/** Returns false when the browser refuses to store anything, e.g. in some private windows. */
export function writeProgress(done: ReadonlySet<string>): boolean {
	try {
		localStorage.setItem(PROGRESS_KEY, JSON.stringify([...done]));
		return true;
	} catch {
		return false;
	}
}

/* ---------- Pipe list ---------- */

export interface PipeRow {
	fluid: string;
	from: string;
	to: string;
	/** Litres per batch at the receiving end, or a dash for tanks. */
	use: string;
	mode: string;
	note: string;
	conduit: string;
	id: string;
}

export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = "";
	let quoted = false;
	const body = text.replace(/^\uFEFF/, "");
	for (let i = 0; i < body.length; i++) {
		const ch = body[i];
		if (quoted) {
			if (ch !== '"') cell += ch;
			else if (body[i + 1] === '"') {
				cell += '"';
				i++;
			} else quoted = false;
		} else if (ch === '"') quoted = true;
		else if (ch === ",") {
			row.push(cell);
			cell = "";
		} else if (ch === "\n") {
			row.push(cell.replace(/\r$/, ""));
			rows.push(row);
			row = [];
			cell = "";
		} else cell += ch;
	}
	if (cell || row.length) rows.push([...row, cell]);
	return rows;
}

export function parsePipes(csv: string): PipeRow[] {
	const [head, ...rows] = parseCsv(csv);
	const at = (name: string) => {
		const i = head.indexOf(name);
		if (i < 0) throw new Error(`流体接线表缺少「${name}」列`);
		return i;
	};
	const [fluid, from, to, use, mode, note, id] = [
		"流体（游戏内中文）",
		"源设备或供给端",
		"目标设备或接收端",
		"目标每批消耗（L）",
		"供给方式",
		"分流与接管说明",
		"拓扑物料 ID"
	].map(at);
	const conduit = at("高流量导管推荐");
	return rows
		.filter(r => r.length === head.length)
		.map(r => ({ fluid: r[fluid], from: r[from], to: r[to], use: r[use], mode: r[mode], note: r[note], conduit: r[conduit], id: r[id] }));
}

/** Pipes that end at, or start from, a machine built in this step. */
export function pipesOf(step: GuideStep, pipes: PipeRow[]): PipeRow[] {
	const mine = (end: string) => step.stages.some(stage => end.startsWith(`${stage}-`));
	return pipes.filter(p => mine(p.from) || mine(p.to));
}
