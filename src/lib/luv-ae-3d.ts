/**
 * 3D block models for the LuV-AE explorer. Pure data and grid maths: no DOM, no renderer.
 *
 * Structure layouts are the `IStructureDefinition` shapes of GT5-Unofficial 5.09.54.265, the build that ships
 * with GTNH 2.9.0. Hatch positions are examples: any cell that accepts the hatch works in game.
 */

export type Vec3 = [number, number, number];
/** Horizontal faces as seen by someone standing in front of the controller. */
export type Face = "front" | "back" | "left" | "right" | "top" | "bottom";
export type Paint = "红色" | "蓝色" | "无色";

export const FACE_NORMALS: Record<Face, Vec3> = {
	front: [0, 0, 1],
	back: [0, 0, -1],
	left: [-1, 0, 0],
	right: [1, 0, 0],
	top: [0, 1, 0],
	bottom: [0, -1, 0]
};

export interface BlockLook {
	name: string;
	tex: string;
	top?: string;
	/** Face texture of a block that has a distinct front. */
	front?: string;
	/** GregTech material colour multiplied into a greyscale texture. */
	tint?: string;
	/** Lets neighbouring faces show through: frames, glass, grates and water. */
	open?: boolean;
	/** Alpha-blended instead of cut out. */
	fluid?: boolean;
}

export const BLOCKS = {
	chem: { name: "化学惰性机械方块", tex: "c_chem" },
	steel: { name: "脱氧钢机械方块", tex: "c_steel" },
	stainless: { name: "洁净不锈钢机械方块", tex: "c_stainless" },
	tungsten: { name: "强化钨钢机械方块", tex: "c_tungsten" },
	frost: { name: "防冻机械方块", tex: "c_frost" },
	heat: { name: "隔热机械方块", tex: "c_heat" },
	ems: { name: "磁场科技机械方块", tex: "c_ems" },
	gear: { name: "钢齿轮箱机械方块", tex: "c_gear" },
	grate: { name: "格栅机械方块", tex: "c_grate" },
	ptfe: { name: "聚四氟乙烯管道方块", tex: "c_ptfe" },
	pipe: { name: "青铜管道方块", tex: "c_pipe" },
	tinpipe: { name: "锡物品管道方块", tex: "c_tinpipe" },
	brasspipe: { name: "黄铜物品管道方块", tex: "c_brasspipe" },
	turbine: { name: "钛涡轮机械方块", tex: "c_turbine" },
	mixer: { name: "搅拌机机械方块", tex: "c_mixer" },
	sieve: { name: "工业筛选机机械方块", tex: "c_sieve" },
	sievegrate: { name: "大型筛选格栅", tex: "c_sievegrate", open: true },
	vacuum: { name: "真空机械方块", tex: "c_vacuum", top: "c_vacuum_top" },
	macerator: { name: "粉碎机机械方块", tex: "c_macerator" },
	wash: { name: "洗矿厂机械方块", tex: "c_wash", top: "c_wash_top" },
	centrifuge: { name: "离心机机械方块", tex: "c_centrifuge" },
	thermal: { name: "热处理机械方块", tex: "c_thermal" },
	electrolyzer: { name: "电解机机械方块", tex: "c_electrolyzer" },
	redstoneLamp: { name: "红石灯", tex: "mc_redstone_lamp_on" },
	coil: { name: "白铜线圈方块", tex: "coil" },
	coilTpv: { name: "钛铂钒合金线圈方块", tex: "coil_tpv" },
	solenoid: { name: "EV螺线管超导线圈", tex: "solenoid", top: "solenoid_top" },
	glass: { name: "任意分级玻璃", tex: "glass", open: true },
	hull: { name: "LV机械方块", tex: "hull_lv" },
	frameSteel: { name: "钢框架", tex: "frame", tint: "#808080", open: true },
	frameHssg: { name: "高速钢-G框架", tex: "frame", tint: "#999900", open: true },
	frameRedSteel: { name: "红钢框架", tex: "frame", tint: "#8c6464", open: true },
	frameMagnetic: { name: "Magnetic Neodymium框架", tex: "frame_mag", tint: "#646464", open: true },
	frameAquatic: { name: "防水钢框架", tex: "frame_gtpp", tint: "#7878b4", open: true },
	frameEglin: { name: "埃格林钢框架", tex: "frame_gtpp", tint: "#8b4513", open: true },
	framePotin: { name: "铅青铜框架", tex: "frame_gtpp", tint: "#c99781", open: true },
	sheetTungsten: { name: "钨板金属", tex: "sheet", tint: "#4a4a50" },
	blockCopper: { name: "铜块", tex: "metal_dull", tint: "#ff6400" },
	blockZinc: { name: "锌块", tex: "metal", tint: "#faf0f0" },
	water: { name: "水", tex: "water", open: true, fluid: true },
	hullHv: { name: "HV 机器外壳", tex: "hull_hv" },
	hullIv: { name: "IV 机器外壳", tex: "hull_iv" },
	meController: { name: "ME控制器", tex: "me_fluix+me_controller", front: "me_fluix+me_controller" },
	meDrive: { name: "ME驱动器", tex: "me_drive_side", front: "me_drive" },
	meInterface: { name: "ME接口", tex: "me_interface" },
	drawer: { name: "锁定抽屉", tex: "drawer_side", front: "drawer" },
	drawerController: { name: "抽屉控制器", tex: "drawer_side", front: "drawer_controller" }
} satisfies Record<string, BlockLook>;

export type BlockId = keyof typeof BLOCKS;

/* ---------- Hatches ---------- */

export type HatchKind = "meIn" | "meOut" | "itemIn" | "itemOut" | "fluidIn" | "fluidOut" | "energy" | "maintenance" | "muffler" | "magnet";

export const HATCHES: Record<HatchKind, { name: string; tex: string[] }> = {
	meIn: { name: "存储输入总线（ME）（GT 2718）", tex: ["o_me_in"] },
	meOut: { name: "输出总线（ME）（GT 2710）", tex: ["o_me_out"] },
	itemIn: { name: "输入总线", tex: ["o_pipe_in", "o_item_in"] },
	itemOut: { name: "输出总线", tex: ["o_pipe_out", "o_item_out"] },
	fluidIn: { name: "输入仓", tex: ["o_pipe_in", "o_fluid_in"] },
	fluidOut: { name: "输出仓", tex: ["o_pipe_out", "o_fluid_out"] },
	energy: { name: "能源仓", tex: ["o_energy"] },
	maintenance: { name: "维护仓", tex: ["o_maint"] },
	muffler: { name: "消声仓", tex: ["o_muffler"] },
	magnet: { name: "电磁铁支架（GT 359）", tex: ["o_magnet"] }
};

export interface HatchSpec {
	kind: HatchKind;
	/** What the hatch carries, e.g. a fluid name. */
	label?: string;
	/** Overrides the kind's generic in-game name. */
	name?: string;
	paint?: Paint;
	/** Only the top layer accepts it, e.g. exhaust gas of the blast furnace. */
	top?: boolean;
}

/* ---------- Structures ---------- */

const SOLIDS: HatchKind[] = ["meIn", "meOut", "itemIn", "itemOut", "energy", "maintenance"];
const FLUIDS: HatchKind[] = ["fluidIn", "fluidOut"];

interface CharDef {
	block: BlockId;
	/** Hatch kinds this cell accepts instead of its casing. */
	hatches?: HatchKind[];
}

export interface StructureDef {
	name: string;
	meta: number;
	/** `rows[y][z][x]`, top layer first and front row first, one character per block. */
	layers: string[][];
	chars: Record<string, CharDef>;
	/** Casing behind the controller face. */
	casing: BlockId;
	face: string[];
	/** Cells that must hold one specific hatch. */
	fixed?: Record<string, HatchKind>;
	muffler?: boolean;
	note: string;
}

/** Some sources write slices front to back (`[z][y][x]`); the page works in layers (`[y][z][x]`). */
function transpose(slices: string[][]): string[][] {
	return slices[0].map((_, y) => slices.map(slice => slice[y]));
}

const LCR: StructureDef = {
	name: "大型化学反应釜",
	meta: 1169,
	layers: [
		["ccc", "cxc", "ccc"],
		["c~c", "xpx", "cxc"],
		["ccc", "ckc", "ccc"]
	],
	chars: {
		c: { block: "chem", hatches: [...SOLIDS, ...FLUIDS] },
		x: { block: "chem", hatches: [...SOLIDS, ...FLUIDS] },
		p: { block: "ptfe" },
		k: { block: "coil" }
	},
	casing: "chem",
	face: ["f_lcr"],
	note: "正中是 1 块聚四氟乙烯管道方块，六个面的中心任选一处放 1 块线圈方块，其余位置放外壳或仓室。"
};

export const STRUCTURES = {
	macerator: {
		name: "工业粉碎机",
		meta: 15539,
		layers: [
			["ccccc", "c   c", "c   c", "c   c", "ccccc"],
			["dcccd", "ca ac", "ca ac", "ca ac", "dcecd"],
			["dcecd", "c b c", "c b c", "c b c", "dcecd"],
			["dcecd", "ca ac", "ca ac", "ca ac", "dcecd"],
			["dcecd", "c b c", "c b c", "c b c", "dcecd"],
			["dcccd", "ca ac", "ca ac", "ca ac", "dcecd"],
			["cc~cc", "ccccc", "ccccc", "ccccc", "ccccc"]
		],
		chars: {
			c: { block: "macerator", hatches: [...SOLIDS, "muffler"] },
			a: { block: "gear" },
			b: { block: "grate" },
			d: { block: "frameHssg" },
			e: { block: "glass" }
		},
		casing: "macerator",
		face: ["f_macerator"],
		muffler: true,
		note: "图示为 2 级结构（5×7×5）。控制器在正面底层正中，2 级结构需要高级机械方块才能启用全部副产槽位。"
	},
	washer: {
		name: "工业洗矿厂",
		meta: 15550,
		layers: transpose([
			["     ", " ccc ", " c~c ", " ccc "],
			["   b ", "cdadc", "cbddc", "ccccc"],
			["  b  ", "cdadc", "cdbdc", "ccccc"],
			[" b   ", "cdadc", "cddbc", "ccccc"],
			["c   c", "cbabc", "cdbdc", "ccccc"],
			["c  bc", "cdadc", "cbddc", "ccccc"],
			["c b c", "cdadc", "cdbdc", "ccccc"],
			["cb  c", "cdadc", "cddbc", "ccccc"],
			[" ccc ", " ccc ", " ccc ", " ccc "]
		]),
		chars: {
			a: { block: "gear" },
			b: { block: "frameSteel" },
			c: { block: "wash", hatches: [...SOLIDS, "fluidIn", "muffler"] },
			d: { block: "water" }
		},
		casing: "wash",
		face: ["f_wash"],
		muffler: true,
		note: "长 9 格的开顶水槽。槽内水位可以留空，机器成型后只看结构方块。"
	},
	bath: {
		name: "工业化学浸洗机",
		meta: 15551,
		layers: transpose([
			["aabaa", "aeeea", "ae~ea", "aeeea"],
			["  b  ", "efdfe", "efdfe", "eeeee"],
			["     ", "efffe", "efffe", "eeeee"],
			["  b  ", "efcfe", "efcfe", "eeeee"],
			["aabaa", "aeeea", "aeeea", "aeeea"]
		]),
		chars: {
			a: { block: "frameAquatic" },
			b: { block: "chem" },
			c: { block: "blockCopper" },
			d: { block: "blockZinc" },
			e: { block: "wash", hatches: [...SOLIDS, ...FLUIDS, "muffler"] },
			f: { block: "water" }
		},
		casing: "wash",
		face: ["f_wash"],
		muffler: true,
		note: "槽里立着 2 块锌块和 2 块铜块作电极，锌在前、铜在后。"
	},
	centrifuge: {
		name: "工业离心机",
		meta: 15512,
		layers: transpose([
			[" ccc ", "c   c", "c   c", "c   c", " ccc "],
			[" aaa ", "accca", "ac~ca", "accca", " aaa "],
			["  c  ", " bbb ", "cbbbc", " bbb ", "  c  "],
			["  c  ", " bbb ", "cbbbc", " bbb ", "  c  "],
			[" aaa ", "accca", "accca", "accca", " aaa "]
		]),
		chars: {
			a: { block: "frameEglin" },
			b: { block: "sievegrate" },
			c: { block: "centrifuge", hatches: [...SOLIDS, ...FLUIDS, "muffler"] }
		},
		casing: "centrifuge",
		face: ["turbine5"],
		muffler: true,
		note: "控制器比最前面的护圈缩进 1 格，周围 8 格外壳会一起显示转子面。"
	},
	thermal: {
		name: "工业热力精炼厂",
		meta: 15538,
		layers: transpose([
			[" fff ", " fff ", "     ", "     ", "     ", "     ", " fff ", " f~f "],
			["fffff", "fbdbf", "  d  ", "  e  ", "  e  ", "f d f", "fbdbf", "fffff"],
			["fffff", "fdcdf", "fdcdf", " ece ", "fecef", "fdcdf", "fdcdf", "fffff"],
			["fffff", "f d f", "f d f", "f e f", "f e f", "f d f", "f d f", "fffff"],
			["fffff", "efafe", "efafe", "efafe", "efafe", "efafe", "efafe", "fffff"],
			[" fff ", "     ", "     ", "     ", "     ", "     ", "     ", " fff "]
		]),
		chars: {
			a: { block: "glass" },
			b: { block: "heat" },
			c: { block: "solenoid" },
			d: { block: "coilTpv" },
			e: { block: "frameRedSteel" },
			f: { block: "thermal", hatches: [...SOLIDS, "muffler"] }
		},
		casing: "thermal",
		face: ["f_thermal"],
		muffler: true,
		note: "16 块线圈配 6 块螺线管。推荐钛铂钒合金（TPV）线圈与 EV 螺线管，线圈必须全部同级。"
	},
	sifter: {
		name: "工业筛选机",
		meta: 15542,
		layers: transpose([
			["bbbbb", "abbba", "a   a", "a   a", "ab~ba", "bbbbb"],
			["b   b", "bcccb", " ccc ", "     ", "b   b", "bbbbb"],
			["b   b", "bcccb", " ccc ", "  c  ", "b   b", "bbbbb"],
			["b   b", "bcccb", " ccc ", "     ", "b   b", "bbbbb"],
			["bbbbb", "abbba", "a   a", "a   a", "abbba", "bbbbb"]
		]),
		chars: {
			a: { block: "frameSteel" },
			b: { block: "sieve", hatches: [...SOLIDS, ...FLUIDS, "muffler"] },
			c: { block: "sievegrate" }
		},
		casing: "sieve",
		face: ["f_sifter"],
		muffler: true,
		note: "控制器在正面第 2 层正中，中间悬着三层漏斗形筛选格栅。"
	},
	electrolyzer: {
		name: "工业电解机",
		meta: 15514,
		layers: transpose([
			[" ddd ", "     ", "     ", "     ", " ddd "],
			["ddddd", " ada ", " a~a ", " ada ", "ddddd"],
			["dcdbd", " cdb ", " cdb ", " cdb ", "ddddd"],
			["ddddd", " ada ", " ada ", " ada ", "ddddd"],
			[" ddd ", "     ", "     ", "     ", " ddd "]
		]),
		chars: {
			a: { block: "framePotin" },
			b: { block: "brasspipe" },
			c: { block: "tinpipe" },
			d: { block: "electrolyzer", hatches: [...SOLIDS, ...FLUIDS, "muffler"] }
		},
		casing: "electrolyzer",
		face: ["f_electrolyzer"],
		muffler: true,
		note: "从正面看，中层左列是锡物品管道方块，右列是黄铜物品管道方块。"
	},
	mixer: {
		name: "工业搅拌机",
		meta: 15566,
		layers: transpose([
			[" ddd ", " eee ", "     ", "     ", "     ", " e~e ", " ddd "],
			["deeed", "eaaae", " aaa ", " aaa ", " aaa ", "eaaae", "deeed"],
			["deeed", "ebcbe", "ebcbe", "ebcbe", "ebcbe", "ebcbe", "deeed"],
			["deeed", "eaaae", " aaa ", " aaa ", " aaa ", "eaaae", "deeed"],
			[" ddd ", " eee ", "  e  ", "  e  ", "  e  ", " eee ", " ddd "]
		]),
		chars: {
			a: { block: "glass" },
			b: { block: "tinpipe" },
			c: { block: "turbine" },
			d: { block: "sheetTungsten" },
			e: { block: "mixer", hatches: [...SOLIDS, ...FLUIDS, "muffler"] }
		},
		casing: "mixer",
		face: ["f_mixer"],
		muffler: true,
		note: "中轴是钛涡轮机械方块，两侧夹同级的物品管道方块，外面罩玻璃。"
	},
	lcr: LCR,
	ebf: {
		name: "工业高炉",
		meta: 1000,
		layers: [
			["fff", "fmf", "fff"],
			["ccc", "c c", "ccc"],
			["ccc", "c c", "ccc"],
			["b~b", "bbb", "bbb"]
		],
		chars: {
			f: { block: "heat", hatches: ["fluidOut"] },
			m: { block: "heat", hatches: ["muffler"] },
			c: { block: "coil" },
			b: { block: "heat", hatches: [...SOLIDS, ...FLUIDS] }
		},
		casing: "heat",
		face: ["f_ebf"],
		fixed: { m: "muffler" },
		muffler: true,
		note: "消声仓固定在顶层正中。顶层与底层均可装流体输出仓（如一氧化碳、氟、氟化钙），其余仓室装在底层。"
	},
	freezer: {
		name: "真空冷冻机",
		meta: 1002,
		layers: [
			["ccc", "ccc", "ccc"],
			["c~c", "c c", "ccc"],
			["ccc", "ccc", "ccc"]
		],
		chars: { c: { block: "frost", hatches: [...SOLIDS, ...FLUIDS] } },
		casing: "frost",
		face: ["f_freezer"],
		note: "3×3×3 空心，控制器在正面正中，没有消声仓。"
	},
	cracker: {
		name: "石油裂化机",
		meta: 1160,
		layers: [
			["lcmcr", "lcmcr", "lcmcr"],
			["lc~cr", "l   r", "lcmcr"],
			["lcmcr", "lcmcr", "lcmcr"]
		],
		chars: {
			c: { block: "coil" },
			l: { block: "stainless", hatches: ["fluidIn", "energy", "maintenance"] },
			r: { block: "stainless", hatches: ["fluidOut", "energy", "maintenance"] },
			m: { block: "stainless", hatches: ["fluidIn", "energy", "maintenance"] }
		},
		casing: "stainless",
		face: ["f_cracker"],
		note: "蒸汽走中间一圈的输入仓，浊溶液走一侧，裂化产物从另一侧引出。两侧可以整体对调。"
	},
	magnet: {
		name: "磁通量效应监视器",
		meta: 358,
		layers: transpose([
			["  ccc  ", "       ", "       ", "       ", "       ", "  b~b  "],
			[" cc cc ", "       ", "  bbb  ", "  aaa  ", "  beb  ", " bbbbb "],
			["cc   cc", "       ", " bbbbb ", " a   a ", " bbbbb ", "bbbbbbb"],
			["c     c", "c     c", "cbbbbbc", "ca c ac", "cbbbbbc", "bbbbbbb"],
			["cc   cc", "       ", " bbbbb ", " a   a ", " bbbbb ", "bbbbbbb"],
			[" cc cc ", "       ", "  bbb  ", "  aaa  ", "  bbb  ", " bbbbb "],
			["  ccc  ", "   c   ", "   c   ", "   c   ", "   c   ", "  bbb  "]
		]),
		chars: {
			a: { block: "glass" },
			b: { block: "ems", hatches: SOLIDS },
			c: { block: "frameMagnetic" },
			e: { block: "ems", hatches: ["magnet"] }
		},
		casing: "ems",
		face: ["f_ems"],
		fixed: { e: "magnet" },
		note: "7×7×6，无流体仓、无消声仓。电磁铁支架固定在控制器正后上方，里面放钢制电磁铁。"
	},
	digester: {
		name: "煮解池",
		meta: 10500,
		layers: [
			["       ", " ttttt ", " t   t ", " t   t ", " t   t ", " ttttt ", "       "],
			["  ttt  ", " t   t ", "t     t", "t     t", "t     t", " t   t ", "  ttt  "],
			[" tccct ", "tc   ct", "c     c", "c     c", "c     c", "tc   ct", " tccct "],
			[" tt~tt ", "thhhhht", "thsssht", "thsssht", "thsssht", "thhhhht", " ttttt "]
		],
		chars: {
			t: { block: "tungsten", hatches: [...SOLIDS, ...FLUIDS, "muffler"] },
			h: { block: "heat" },
			s: { block: "stainless" },
			c: { block: "coil" }
		},
		casing: "tungsten",
		face: ["f_cracker"],
		muffler: true,
		note: "口部敞开的反应池。第 2 层是一圈 16 块线圈，炉温要到 800 K。"
	},
	dissolver: {
		name: "溶解罐",
		meta: 10501,
		layers: [
			[" sss ", "sssss", "sssss", "sssss", " sss "],
			["sgggs", "g   g", "g   g", "g   g", "sgggs"],
			["sgggs", "g   g", "g   g", "g   g", "sgggs"],
			["ss~ss", "shhhs", "shhhs", "shhhs", "sssss"],
			["s   s", "     ", "     ", "     ", "s   s"]
		],
		chars: {
			s: { block: "stainless", hatches: [...SOLIDS, ...FLUIDS] },
			h: { block: "heat" },
			g: { block: "glass" }
		},
		casing: "stainless",
		face: ["f_cracker"],
		note: "玻璃罐身加 4 只支脚。水仓与泥浆仓的总容量要精确 10∶1，否则停机并销毁仓内流体。"
	},
	dehydrator: {
		name: "真空干燥炉",
		meta: 995,
		layers: [
			["ccc", "ccc", "ccc"],
			["hhh", "h h", "hhh"],
			["hhh", "h h", "hhh"],
			["hhh", "h h", "hhh"],
			["c~c", "ccc", "ccc"]
		],
		chars: {
			c: { block: "vacuum", hatches: [...SOLIDS, ...FLUIDS, "muffler"] },
			h: { block: "coil" }
		},
		casing: "vacuum",
		face: ["f_dehydrator"],
		muffler: true,
		note: "上下两层外壳夹 24 块线圈。用螺丝刀切到脱水模式。"
	},
	chemplant: {
		name: "埃克森美孚化工厂",
		meta: 998,
		layers: [
			["ccccccc", "ccccccc", "ccccccc", "ccccccc", "ccccccc", "ccccccc", "ccccccc"],
			["c     c", " mmmmm ", " mhhhm ", " mhhhm ", " mhhhm ", " mmmmm ", "c     c"],
			["c     c", "       ", "  ppp  ", "  ppp  ", "  ppp  ", "       ", "c     c"],
			["c     c", "       ", "  hhh  ", "  hhh  ", "  hhh  ", "       ", "c     c"],
			["c     c", "       ", "  ppp  ", "  ppp  ", "  ppp  ", "       ", "c     c"],
			["c     c", " mmmmm ", " mhhhm ", " mhhhm ", " mhhhm ", " mmmmm ", "c     c"],
			["ccc~ccc", "cmmmmmc", "cmmmmmc", "cmmmmmc", "cmmmmmc", "cmmmmmc", "ccccccc"]
		],
		chars: {
			c: { block: "steel", hatches: [...SOLIDS, ...FLUIDS] },
			m: { block: "hull" },
			h: { block: "coil" },
			p: { block: "pipe" }
		},
		casing: "steel",
		face: ["f_chemplant"],
		note: "7×7×7。外壳用脱氧钢机械方块即够本线使用；内部 57 块分级机械方块同步限制全部 5 类仓室等级上限（LV 机械方块须配 ≤LV 仓与 2× LV 能源仓）。"
	},
	extractor: {
		name: "进阶流体提取机 II",
		meta: 513,
		layers: [["~"]],
		chars: {},
		casing: "hullHv",
		face: ["f_extractor"],
		note: "HV 单方块机器。每台只接一种气冰，流体从自动输出面引出。"
	},
	heater: {
		name: "进阶流体加热器 IV",
		meta: 625,
		layers: [["~"]],
		chars: {},
		casing: "hullIv",
		face: ["f_heater"],
		note: "IV 单方块机器。单方块不装仓室，直接在机身侧面接流体管道。"
	},
	chemicalDehydrator: {
		name: "化学脱水机 III",
		meta: 815,
		layers: [["~"]],
		chars: {},
		casing: "hullIv",
		face: ["f_dehydrator"],
		note: "LuV 单方块机器（经济备选 IV 化学脱水机 II GT 814）。单方块不装仓室，实体格放 08 号电路，产物自动弹出进子网空白 ME接口，水直排流体回收。"
	}
} satisfies Record<string, StructureDef>;

export type StructureId = keyof typeof STRUCTURES;

export function structureDef(id: StructureId): StructureDef {
	return STRUCTURES[id];
}

const BY_NAME = new Map<string, StructureId>(Object.entries(STRUCTURES).map(([id, s]) => [s.name, id as StructureId]));

/** Structure of a machine by its in-game name, or undefined for things without a model. */
export function structureOf(machine: string): StructureId | undefined {
	return BY_NAME.get(machine);
}

/* ---------- Voxels ---------- */

/** One box in the scene. Coordinates are block units; +x is right, +y is up, +z is toward the viewer. */
/** Texture of one side of a box. Pixel windows count from the top left on a 16-pixel grid, whatever the file's size. */
export interface Skin {
	/** Texture name. `a+b` stacks b on a; `a*#rrggbb` multiplies a layer. */
	tex: string;
	/** Window `[left, top, right, bottom]`; the whole texture by default. */
	px?: [number, number, number, number];
	/** Along the box: blocks per repeat, or `cell` to line up with the block grid like in game. Stretched once by default. */
	tile?: number | "cell";
	/** The texture's top points along the box instead of its right-hand side. */
	upright?: boolean;
}

/** Skins of a box that has a direction, such as a pipe or a bus. Side textures always run along `toward`. */
export interface BoxSkin {
	toward: Face;
	side: Skin;
	/** Face at the `toward` end; defaults to the side skin. */
	end?: Skin;
	/** Face at the other end; defaults to `end`. */
	tail?: Skin;
}

export interface Voxel {
	at: Vec3;
	/** Size in blocks. Omitted for a full block. */
	size?: Vec3;
	block?: BlockId;
	/** Texture for boxes that are not catalogue blocks, such as cables and conduits. */
	tex?: string;
	skin?: BoxSkin;
	tint?: string;
	/** Decals drawn over one face. */
	decal?: { face: Face; tex: string[]; tint?: string };
	/** Selecting any voxel selects everything with the same part key. */
	part: string;
}

export interface ScenePart {
	key: string;
	name: string;
	detail?: string;
	/** Icon texture name. */
	icon: string;
	tint?: string;
	paint?: Paint;
	count: number;
	/** Where to read more, as an app hash without the leading #. */
	url?: string;
}

export interface Scene {
	voxels: Voxel[];
	parts: ScenePart[];
}

export const PAINT_TINT: Record<Paint, string | undefined> = { 红色: "#e0473c", 蓝色: "#3f6fe0", 无色: undefined };

export function structureSize(id: StructureId): { width: number; height: number; depth: number } {
	const { layers } = structureDef(id);
	return { width: layers[0][0].length, height: layers.length, depth: layers[0].length };
}

interface Cell {
	pos: Vec3;
	ch: string;
}

function structureCells(id: StructureId): Cell[] {
	const { layers } = structureDef(id);
	const cells: Cell[] = [];
	for (const [y, rows] of layers.entries()) {
		for (const [z, row] of rows.entries()) {
			for (const [x, ch] of [...row].entries()) {
				if (ch !== " ") cells.push({ pos: [x, layers.length - 1 - y, -z], ch });
			}
		}
	}
	return cells;
}

const keyOf = (p: Vec3) => p.join(",");
const shift = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Inputs go left, products go right, services go to the back: the same reading order as the 2D blueprints. */
const SIDE_ORDER: Record<HatchKind, Face[]> = {
	meIn: ["front", "left", "back", "right"],
	itemIn: ["front", "left", "back", "right"],
	fluidIn: ["left", "front", "back", "right", "top"],
	meOut: ["front", "right", "back", "left"],
	itemOut: ["front", "right", "back", "left"],
	fluidOut: ["right", "front", "back", "left", "top"],
	energy: ["back", "right", "left", "front"],
	maintenance: ["back", "left", "right", "front"],
	muffler: ["top", "back", "left", "right"],
	magnet: ["front", "top"]
};

export interface PlacedHatch extends HatchSpec {
	pos: Vec3;
	face: Face;
}

/** Give every hatch its own legal, exposed cell. Hatches that do not fit are returned in `left`. */
export function placeHatches(id: StructureId, specs: HatchSpec[]): { placed: PlacedHatch[]; left: HatchSpec[] } {
	const def = structureDef(id);
	const cells = structureCells(id);
	const taken = new Set(cells.map(c => keyOf(c.pos)));
	const used = new Set<string>();
	const placed: PlacedHatch[] = [];
	const left: HatchSpec[] = [];
	const top = def.layers.length - 1;
	const controller = cells.find(c => c.ch === "~")?.pos ?? [0, 0, 0];
	const outside = (pos: Vec3, face: Face) => !taken.has(keyOf(shift(pos, FACE_NORMALS[face])));
	const fixedKinds = new Set(Object.values(def.fixed ?? {}));
	const all: HatchSpec[] = [...[...fixedKinds].map(kind => ({ kind })), ...specs.filter(s => !fixedKinds.has(s.kind))];
	for (const spec of all) {
		let best: { cell: Cell; face: Face; score: number } | undefined;
		for (const cell of cells) {
			if (used.has(keyOf(cell.pos)) || !def.chars[cell.ch]?.hatches?.includes(spec.kind)) continue;
			for (const [rank, face] of SIDE_ORDER[spec.kind].entries()) {
				if (!outside(cell.pos, face)) continue;
				// Mufflers need the top; the rest stay near the controller's height so they are easy to reach.
				if (spec.top && cell.pos[1] !== top) continue;
				const height = spec.kind === "muffler" || spec.top ? top - cell.pos[1] : Math.abs(cell.pos[1] - controller[1]);
				const side = spec.kind === "fluidOut" || spec.kind === "meOut" || spec.kind === "itemOut" ? -cell.pos[0] : cell.pos[0];
				const score = rank * 100 + height * 10 - cell.pos[2] + side * 0.1;
				if (!best || score < best.score) best = { cell, face, score };
			}
		}
		if (best) {
			used.add(keyOf(best.cell.pos));
			placed.push({ ...spec, pos: best.cell.pos, face: best.face });
		} else left.push(spec);
	}
	return { placed, left };
}

/** Hatches every multiblock needs besides its own inputs and outputs. */
export function serviceHatches(id: StructureId): HatchSpec[] {
	const def = structureDef(id);
	if (def.layers.length === 1) return [];
	return [{ kind: "energy" }, { kind: "maintenance" }, ...(def.muffler ? [{ kind: "muffler" } as HatchSpec] : [])];
}

export interface MachineOptions {
	origin?: Vec3;
	hatches?: HatchSpec[];
	/** Overrides the controller's detail line when drawing a standalone machine. */
	controllerDetail?: string;
	/** Prefix for part keys, so that two machines of one kind stay separate. */
	prefix?: string;
	/** Collapse every voxel into one part, for overview scenes. */
	single?: { name: string; detail?: string; url?: string };
	/** Machine name for assembly scenes: blocks and service hatches become one part, material hatches stay separate. */
	body?: string;
}

const TURBINE_RING: Record<string, number> = { "-1,1": 1, "0,1": 2, "1,1": 3, "-1,0": 4, "1,0": 6, "-1,-1": 7, "0,-1": 8, "1,-1": 9 };

export function machineScene(id: StructureId, options: MachineOptions = {}): Scene {
	const { origin = [0, 0, 0], hatches = [], controllerDetail, prefix = "", single, body } = options;
	const def = structureDef(id);
	const { placed } = placeHatches(id, [...hatches, ...serviceHatches(id)]);
	const hatchAt = new Map(placed.map(h => [keyOf(h.pos), h]));
	const voxels: Voxel[] = [];
	const parts = new Map<string, ScenePart>();
	const add = (voxel: Voxel, info: Omit<ScenePart, "count" | "key">) => {
		let part = info;
		if (body) {
			if (voxel.part.startsWith("hatch:") && info.detail) part = { ...info, detail: `${info.detail} · ${body}` };
			else {
				voxel.part = "controller";
				part = { name: body, detail: `GT ${def.meta} 整机`, icon: def.face[0] };
			}
		}
		const key = single ? `${prefix}machine` : `${prefix}${voxel.part}`;
		voxels.push({ ...voxel, at: shift(voxel.at, origin), part: key });
		const entry = parts.get(key);
		if (entry) entry.count++;
		else parts.set(key, { key, ...part, ...(single ? { ...single, icon: def.face[0], tint: undefined, paint: undefined } : {}), count: 1 });
	};
	const cells = structureCells(id);
	const controller = cells.find(c => c.ch === "~")?.pos ?? [0, 0, 0];
	for (const { pos, ch } of cells) {
		if (ch === "~") {
			add(
				{ at: pos, block: def.casing, decal: { face: "front", tex: def.face }, part: "controller" },
				{ name: `${def.name}控制器`, detail: controllerDetail ?? `GT ${def.meta}`, icon: def.face[0] }
			);
			continue;
		}
		const hatch = hatchAt.get(keyOf(pos));
		if (hatch) {
			const look = HATCHES[hatch.kind];
			const name = hatch.name ?? look.name;
			add(
				{
					at: pos,
					block: def.casing,
					tint: hatch.paint && PAINT_TINT[hatch.paint],
					decal: { face: hatch.face, tex: look.tex },
					part: `hatch:${name}:${hatch.label ?? ""}:${hatch.paint ?? ""}`
				},
				{ name, detail: hatch.label, icon: look.tex[0], paint: hatch.paint }
			);
			continue;
		}
		const block = def.chars[ch].block;
		const look: BlockLook = BLOCKS[block];
		// The centrifuge spreads its rotor over the ring of casings around the controller.
		const ring =
			id === "centrifuge" && pos[2] === controller[2] ? TURBINE_RING[`${pos[0] - controller[0]},${pos[1] - controller[1]}`] : undefined;
		add(
			{ at: pos, block, part: `block:${block}`, ...(ring ? { decal: { face: "front", tex: [`turbine${ring}`] } } : {}) },
			{ name: look.name, icon: look.tex, tint: look.tint }
		);
	}
	const whole = body && parts.get(`${prefix}controller`);
	if (whole) whole.count = 1;
	// The list reads as an assembly order: controller, hatches, then the bulk blocks.
	const rank = ({ key }: ScenePart) => ["controller", "hatch:", "block:"].findIndex(k => key.startsWith(prefix + k));
	return { voxels, parts: [...parts.values()].sort((a, b) => rank(a) - rank(b)) };
}

/** Casing and block counts of a bare structure, before any hatch replaces a casing. */
export function structureBom(id: StructureId): { block: BlockId; name: string; count: number }[] {
	const def = structureDef(id);
	const counts = new Map<BlockId, number>();
	for (const { ch } of structureCells(id)) {
		if (ch === "~" || def.fixed?.[ch]) continue;
		const { block } = def.chars[ch];
		if (block !== "water") counts.set(block, (counts.get(block) ?? 0) + 1);
	}
	return [...counts].map(([block, count]) => ({ block, name: BLOCKS[block].name, count })).sort((a, b) => b.count - a.count);
}

export function mergeScenes(...scenes: Scene[]): Scene {
	const parts = new Map<string, ScenePart>();
	for (const part of scenes.flatMap(s => s.parts)) {
		const seen = parts.get(part.key);
		if (seen) seen.count += part.count;
		else parts.set(part.key, { ...part });
	}
	return { voxels: scenes.flatMap(s => s.voxels), parts: [...parts.values()] };
}

export function sceneBounds(scene: Scene): { min: Vec3; max: Vec3 } {
	const min: Vec3 = [Infinity, Infinity, Infinity];
	const max: Vec3 = [-Infinity, -Infinity, -Infinity];
	for (const { at, size = [1, 1, 1] } of scene.voxels) {
		for (const axis of [0, 1, 2] as const) {
			min[axis] = Math.min(min[axis], at[axis]);
			max[axis] = Math.max(max[axis], at[axis] + size[axis]);
		}
	}
	return { min, max };
}

/** Fixed name used by every texture on the page. */
/** Files behind a texture name, bottom layer first. */
export const textureLayers = (tex: string) =>
	tex.split("+").map(layer => {
		const [name, tint] = layer.split("*");
		return { name, tint };
	});

export const textureUrl = (name: string) => `/works/luv-ae/textures/${name}.png`;
