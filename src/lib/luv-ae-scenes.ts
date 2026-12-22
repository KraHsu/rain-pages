/** Scenes assembled from the block models: one machine with its real hatches, or a piece of the network. */
import {
	BLOCKS,
	FACE_NORMALS,
	HATCHES,
	STRUCTURES,
	machineScene,
	mergeScenes,
	placeHatches,
	serviceHatches,
	structureOf,
	structureSize,
	type BlockId,
	type BlockLook,
	type Face,
	type HatchSpec,
	type Scene,
	type ScenePart,
	type StructureId,
	type Vec3,
	type Voxel
} from "./luv-ae-3d.ts";
import {
	BAST_STAGE,
	ELECTRO_STAGE,
	INDIUM_STAGE,
	MONO_STAGE,
	PS_STAGE,
	STOCK_STAGE,
	displayName,
	formatCount,
	type GraphsData,
	type SubnetCellSpec,
	type TopologyData
} from "./luv-ae.ts";
import { buildUnitGraph, graphEdgesWithLoops, type GraphModel, type GraphNode } from "./luv-ae-graph.ts";

/* ---------- One device with the hatches its recipes need ---------- */

export interface DeviceRig {
	/** Device id used by the topology, e.g. `独居石处理-溶解罐-1号`. */
	device: string;
	machine: string;
	structure: StructureId;
	hatches: HatchSpec[];
}

/** Exhaust fluids that the blast furnace releases through its muffler layer only. */
const EXHAUST = new Set(["一氧化碳", "二氧化碳", "二氧化硫"]);

/** Exact 10:1 tank sizes from sections 4.7 and 5.5 of the manual. */
const DISSOLVER_TANKS: Record<string, { water: [string, number][]; slurry: [string, number]; out: string }> = {
	[MONO_STAGE]: {
		water: [
			["EV", 128000],
			["MV", 32000]
		],
		slurry: ["LV", 16000],
		out: "EV"
	},
	[BAST_STAGE]: {
		water: [
			["HV", 64000],
			["LV", 16000]
		],
		slurry: ["ULV", 8000],
		out: "LV"
	}
};

/** Ore feeds picked by name although the stage has no automatic bus. */
const BULK_ITEMS: Record<string, string[]> = { 氟石氢洗: ["粉碎的氟石（F）矿石"], 油砂处理: ["粗油砂矿石"] };

const list = (names: Iterable<string>) => [...new Set(names)].map(displayName).join("、");

export function deviceRig(db: TopologyData, model: GraphModel, node: GraphNode): DeviceRig | undefined {
	const tr = db.transport;
	const refs = node.refs ?? [];
	const host = refs.length ? tr.nodes[refs[0]].host : node.id.split("-")[0];
	const stage = db.stages[host];
	const machine = refs.length ? tr.nodes[refs[0]].machine : stage?.setup?.machine;
	const structure = machine ? structureOf(machine) : undefined;
	if (!stage || !machine || !structure) return undefined;
	const rig: DeviceRig = { device: node.id, machine, structure, hatches: [] };
	if (structureSize(structure).height === 1) return rig;

	const edges = graphEdgesWithLoops(model);
	const fluidsIn = new Set(edges.filter(e => e.kind === "pipe" && e.dst === node.id).map(e => e.label));
	const fluidsOut = new Set(edges.filter(e => e.kind === "pipe" && e.src === node.id).map(e => e.label));
	const plan = stage.network.reactors?.find(p => p.device === node.id);
	const paintOf = (fluid: string) => plan?.groups.find(g => g.fluids.includes(fluid))?.paint;
	const storage = stage.network.storage ?? "";
	const owned = new Set(refs);
	const solids = [...tr.edges, ...tr.feeds].filter(e => !e.fluid);
	const drawn = solids.filter(e => e.bus === 2718 && owned.has(e.dst));
	const inbound = solids.filter(e => e.bus !== 2718 && owned.has(e.dst));
	const outbound = solids.filter(e => owned.has(e.src));
	const direct = (e: (typeof solids)[number]) => e.via === "子网物品" && !stage.network.itemSubnet;
	const add = (spec: HatchSpec) => rig.hatches.push(spec);

	// Solid inputs. Automatic pull buses serve bulk ores; anything listed by name uses a manual stocking bus.
	if (node.general && storage.includes("GT 2711")) add({ kind: "meIn", name: "进阶存储输入总线（ME）（GT 2711）", label: "自动拉取本环节物料" });
	if (plan) {
		for (const group of plan.groups) {
			if (!group.bus) continue;
			const manual = group.bus.includes("GT 2718");
			add({
				kind: manual ? "meIn" : "itemIn",
				name: manual ? `${group.bus.startsWith("主网") ? "主网" : "子网"}${HATCHES.meIn.name}` : "输入总线（ULV）（GT 70）",
				label: [
					group.circuit ? `虚拟电路 ${group.circuit} 号` : "",
					group.items?.length ? list(group.items) : "实物槽留空",
					group.optional ? "选配" : ""
				]
					.filter(Boolean)
					.join(" · "),
				paint: group.paint
			});
		}
	} else {
		const subnet = model.edges.find(e => e.kind === "subnet" && e.dst === node.id);
		const listed = subnet ? [subnet.label] : inbound.filter(e => !direct(e)).map(e => e.name);
		if (
			listed.length ||
			(node.general && storage.includes("手动 GT 2718") && !storage.includes("GT 2711")) ||
			(node.general && /1× GT 2718/.test(storage))
		) {
			add({ kind: "meIn", name: `子网${HATCHES.meIn.name}`, label: list([...(stage.samples ?? []), ...(BULK_ITEMS[host] ?? []), ...listed]) });
		}
		if (drawn.length) add({ kind: "meIn", name: `主网${HATCHES.meIn.name}`, label: list(drawn.map(e => e.name)) });
	}
	if (inbound.some(direct)) add({ kind: "itemIn", label: `${list(inbound.filter(direct).map(e => e.name))} · 物品导管直连` });

	// Solid outputs.
	if (node.general || outbound.some(e => !direct(e)))
		add({ kind: "meOut", label: outbound.length ? list(outbound.filter(e => !direct(e)).map(e => e.name)) : "全部固体产物" });
	if (outbound.some(direct)) add({ kind: "itemOut", label: `${list(outbound.filter(direct).map(e => e.name))} · 物品导管直连` });

	const tanks = structure === "dissolver" ? DISSOLVER_TANKS[host] : undefined;
	for (const fluid of fluidsIn) {
		if (tanks && fluid === "水")
			for (const [tier, size] of tanks.water) add({ kind: "fluidIn", name: `输入仓（${tier}）`, label: `水 · ${formatCount(size)} L` });
		else if (tanks)
			add({ kind: "fluidIn", name: `输入仓（${tanks.slurry[0]}）`, label: `${displayName(fluid)} · ${formatCount(tanks.slurry[1])} L` });
		else add({ kind: "fluidIn", label: displayName(fluid), paint: paintOf(fluid) });
	}
	for (const fluid of fluidsOut) {
		const top = structure === "ebf" && EXHAUST.has(fluid);
		add({ kind: "fluidOut", name: tanks ? `输出仓（${tanks.out}）` : undefined, label: `${displayName(fluid)}${top ? " · 顶层" : ""}`, top });
	}
	return rig;
}

export function rigScene(rig: DeviceRig): Scene {
	return machineScene(rig.structure, { hatches: rig.hatches });
}

/** The same machine inside a larger scene, where its casing is not worth listing block by block. */
function rigInScene(rig: DeviceRig, origin: Vec3, prefix: string): Scene {
	return machineScene(rig.structure, { hatches: rig.hatches, origin, prefix, body: rig.device.split("-").slice(1).join(" ") });
}

/** All machine rigs drawn on one stage's blueprint. */
export function stageRigs(db: TopologyData, graphs: GraphsData, stage: string): DeviceRig[] {
	if (!graphs[stage]) return [];
	const model = buildUnitGraph(db, graphs[stage], stage);
	return model.nodes
		.filter(n => n.role === "machine")
		.map(n => deviceRig(db, model, n))
		.filter(rig => rig !== undefined);
}

/* ---------- Network pieces ---------- */

const PX = 1 / 16;
type PartInfo = Omit<ScenePart, "key" | "count">;

const LINES = {
	main: { tex: "cable_main", width: 5 * PX, name: "主网线缆", icon: "cable_main" },
	dense: { tex: "cable_main", width: 9 * PX, name: "主网 ME致密智能线缆", icon: "cable_main" },
	sub: { tex: "cable_sub", width: 5 * PX, name: "子网线缆", icon: "cable_sub" },
	fiber: { tex: "i_fiber", width: 2 * PX, name: "石英纤维", icon: "i_fiber" },
	redstone: { tex: "metal", width: 3 * PX, name: "绝缘红石导管", icon: "i_card_redstone" },
	ender: { tex: "p_ender", width: 6 * PX, name: "末影流体导管", icon: "p_ender" },
	crystal: { tex: "p_crystal", width: 6 * PX, name: "晶化合金末影流体导管", icon: "p_crystal" },
	pink: { tex: "p_pink", width: 6 * PX, name: "晶化粉红史莱姆末影流体导管", icon: "p_pink" },
	item: { tex: "p_item", width: 5 * PX, name: "物品导管", icon: "p_item" }
} as const;
type LineKind = keyof typeof LINES;
const LINE_TINT: Partial<Record<LineKind, string>> = { redstone: "#e0473c" };

class Kit {
	voxels: Voxel[] = [];
	parts = new Map<string, ScenePart>();

	private push(voxel: Voxel, info: PartInfo) {
		this.voxels.push(voxel);
		const part = this.parts.get(voxel.part);
		if (part) part.count++;
		else this.parts.set(voxel.part, { key: voxel.part, ...info, count: 1 });
	}

	block(at: Vec3, block: BlockId, part: string, info: Partial<PartInfo> = {}, extra: Partial<Voxel> = {}) {
		const look: BlockLook = BLOCKS[block];
		this.push({ at, block, part, ...extra }, { name: look.name, icon: look.front ?? look.tex, ...info });
	}

	/** A machine-hull block with a decal, used for super chests and fluid tanks. */
	box(at: Vec3, decal: string, part: string, info: Partial<PartInfo> & { name: string }, hull: BlockId = "hullHv", face: Face = "front") {
		this.push({ at, block: hull, decal: { face, tex: [decal] }, part }, { icon: decal, ...info });
	}

	/** Straight runs between cell centres. Consecutive points must differ on one axis only. */
	line(kind: LineKind, points: Vec3[], part: string, info: Partial<PartInfo> = {}) {
		const { tex, width, name, icon } = LINES[kind];
		const half = width / 2;
		for (let i = 1; i < points.length; i++) {
			const [a, b] = [points[i - 1], points[i]];
			const at = a.map((v, axis) => Math.min(v, b[axis]) + 0.5 - half) as Vec3;
			const size = a.map((v, axis) => Math.abs(v - b[axis]) + width) as Vec3;
			this.push({ at, size, tex, tint: LINE_TINT[kind], part }, { name, icon, ...info });
		}
		const part_ = this.parts.get(part);
		if (part_) part_.count = 1;
	}

	/** An AE part: a plate on `face` of the cell, joined to the cable in its centre. */
	plate(at: Vec3, face: Face, tex: string, part: string, info: PartInfo, cable: "main" | "sub" = "main") {
		const n = FACE_NORMALS[face];
		const thick = 3 * PX;
		const wide = 12 * PX;
		const pos = at.map((v, axis) => v + (n[axis] === 0 ? 2 * PX : n[axis] > 0 ? 1 - thick : 0)) as Vec3;
		const size = n.map(v => (v === 0 ? wide : thick)) as Vec3;
		this.push({ at: pos, size, tex: "me_drive_side", decal: { face, tex: [tex] }, part }, info);
		const { width, tex: cableTex } = LINES[cable];
		const stemAt = at.map((v, axis) => v + (n[axis] === 0 ? 0.5 - width / 2 : n[axis] > 0 ? 0.5 : thick)) as Vec3;
		const stem = n.map(v => (v === 0 ? width : 0.5 - thick)) as Vec3;
		this.push({ at: stemAt, size: stem, tex: cableTex, part }, info);
		const entry = this.parts.get(part);
		if (entry) entry.count = 1;
	}

	/** Storage cells in a drive: one coloured strip per cell, individually selectable. */
	cells(at: Vec3, cells: Pick<SubnetCellSpec, "label" | "items" | "equalDistribution">[]) {
		const tints = ["#f9e2af", "#a6e3a1", "#89dceb", "#f5c2e7"];
		for (const [i, cell] of cells.entries()) {
			const size: Vec3 = [5 * PX, 2 * PX, PX];
			const pos: Vec3 = [at[0] + (i % 2 ? 9 : 2) * PX, at[1] + (12 - 3 * Math.floor(i / 2)) * PX, at[2] + 1];
			this.push(
				{ at: pos, size, tex: "metal", tint: tints[i % tints.length], part: `cell${i + 1}` },
				{
					name: `${displayName(cell.label)}`,
					detail: `${list(cell.items)}${cell.equalDistribution ? " · 配均等分配卡" : ""}`,
					icon: "i_cell16k"
				}
			);
		}
	}

	scene(): Scene {
		return { voxels: this.voxels, parts: [...this.parts.values()] };
	}
}

const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** The free cell in front of a hatch, in scene coordinates. */
function portOf(rig: Pick<DeviceRig, "structure" | "hatches">, origin: Vec3, match: (h: HatchSpec) => boolean): Vec3 {
	const { placed } = placeHatches(rig.structure, [...rig.hatches, ...serviceHatches(rig.structure)]);
	const hatch = placed.find(match);
	if (!hatch) throw new Error(`no matching hatch on ${rig.structure}`);
	return plus(plus(hatch.pos, FACE_NORMALS[hatch.face]), origin);
}

/** Leave the hatch, run in a private lane in front of the machines, and come back to the other hatch. */
function lane(from: Vec3, to: Vec3, z: number, y: number): Vec3[] {
	const points: Vec3[] = [from, [from[0], from[1], z], [from[0], y, z], [to[0], y, z], [to[0], to[1], z], to];
	return points.filter((p, i) => i === 0 || p.some((v, axis) => v !== points[i - 1][axis]));
}

const WRITE_BUS = (detail: string): PartInfo => ({ name: "ME存储总线 · 只写", detail, icon: "i_storage_bus" });
const BLANK_PORT = (detail: string): PartInfo => ({ name: "空白 ME接口", detail, icon: "me_interface" });

/** Step 1: controller faces, feed box and the write-only bridge pattern reused by every stage. */
export function hubScene(): Scene {
	const kit = new Kit();
	kit.block(
		[0, 1, 0],
		"meController",
		"controller",
		{ name: "主网 ME控制器", detail: "推荐接 3 个致密面，共 96 频道，已用 54", icon: "me_controller_lights" },
		{ decal: { face: "front", tex: ["me_controller_lights"] } }
	);
	// Dense face 1: sorting buses, read-only buses and feeding.
	kit.line(
		"dense",
		[
			[1, 1, 0],
			[9, 1, 0]
		],
		"face1",
		{ name: "致密面 1 · 分拣、只读与投料", detail: "21 频道" }
	);
	kit.line(
		"dense",
		[
			[0, 2, 0],
			[0, 3, 0],
			[4, 3, 0]
		],
		"face2",
		{ name: "致密面 2 · 主网取料总线", detail: "14 频道，接 14 只主网 GT 2718" }
	);
	kit.line(
		"dense",
		[
			[-1, 1, 0],
			[-4, 1, 0]
		],
		"face3",
		{ name: "致密面 3 · 回送主网", detail: "19 频道，接 17 只 GT 2710 与 2 个空白 ME接口" }
	);
	// Feed box with its redstone interlock.
	kit.box([-3, 0, 3], "o_schest", "feed", { name: "投料缓冲箱", detail: "未匹配物留在箱里，不设兜底总线" });
	kit.plate([-2, 0, 3], "left", "i_import_bus", "import", {
		name: "ME输入总线",
		detail: "装红石卡，箱体格满率 ≥ 50% 时停止投料",
		icon: "i_import_bus"
	});
	kit.line(
		"main",
		[
			[-2, 0, 3],
			[2, 0, 3],
			[2, 0, 0],
			[2, 1, 0]
		],
		"feedline",
		{ detail: "投料支线，1 频道" }
	);
	kit.block(
		[-3, 0, 4],
		"blockCopper",
		"alarm",
		{ name: "红石比较器与报警灯", detail: "贴投料缓冲箱，≥ 50% 点亮并停矿机", icon: "i_card_redstone" },
		{ size: [1, 0.25, 1], tint: "#e0473c" }
	);
	kit.plate([5, 1, 1], "front", "i_terminal", "terminal", { name: "ME终端", detail: "维护用，1 频道", icon: "i_terminal" });
	kit.line(
		"main",
		[
			[5, 1, 0],
			[5, 1, 1]
		],
		"terminalline",
		{ detail: "终端支线" }
	);
	// Three stages bridged the same way.
	for (const [i, stage] of ["初段粉碎", "蒸馏水洗", "热力离心"].entries()) {
		const x = 4 + i * 2.5;
		const cell = Math.round(x);
		kit.line(
			"main",
			[
				[cell, 1, 0],
				[cell, 0, 0],
				[cell, 0, 3]
			],
			`branch${i}`,
			{ detail: `${stage}分拣支线` }
		);
		kit.plate([cell, 0, 3], "front", "i_storage_bus", `bus${i}`, WRITE_BUS(`${stage} · 装矿典过滤卡，优先级 0`));
		kit.block([cell, 0, 4], "meInterface", `port${i}`, BLANK_PORT(`${stage}子网入口，配置槽留空`));
		kit.line(
			"sub",
			[
				[cell, 0, 5],
				[cell, 0, 7]
			],
			`sub${i}`,
			{ name: `${stage}子网线缆`, detail: "与主网线缆互不相连" }
		);
		kit.line(
			"fiber",
			[
				[cell, 1, 0],
				[cell, 1, 5],
				[cell, 0, 5]
			],
			`fiber${i}`,
			{ detail: "只传电，不传频道" }
		);
	}
	return kit.scene();
}

/** Step 2: one ordinary stage, from the filtered bus to the machine and back. */
export function stageModuleScene(rig: DeviceRig, stage: string): Scene {
	const kit = new Kit();
	const machine = rigInScene(rig, [0, 0, 0], "m:");
	const inbound = portOf(rig, [0, 0, 0], h => h.kind === "meIn");
	const outbound = portOf(rig, [0, 0, 0], h => h.kind === "meOut");
	const z = 4;
	kit.line(
		"dense",
		[
			[-6, 0, z + 3],
			[9, 0, z + 3]
		],
		"trunk",
		{ detail: "主网干线" }
	);
	kit.line(
		"main",
		[
			[-4, 0, z + 3],
			[-4, 0, z + 2]
		],
		"in",
		{ detail: "分拣支线" }
	);
	kit.plate([-4, 0, z + 2], "back", "i_storage_bus", "bus", WRITE_BUS(`${stage} · 装矿典过滤卡，优先级 0`));
	kit.block([-4, 0, z + 1], "meInterface", "port", BLANK_PORT("子网入口，配置槽留空"));
	kit.line("sub", [[-4, 0, z], ...lane([-4, 0, z], inbound, z, 0).slice(1)], "sub", { detail: "免控制器，用石英纤维取电" });
	kit.line(
		"fiber",
		[
			[-5, 0, z + 3],
			[-5, 0, z],
			[-4, 0, z]
		],
		"fiber",
		{ detail: "只传电，不传频道" }
	);
	kit.block([-4, 1, z], "meDrive", "drive", { detail: "插 16k-ME存储元件作本地缓存" });
	kit.cells([-4, 1, z], [{ label: "16k-ME存储元件", items: ["本环节待加工物料"] }]);
	kit.plate([-3, 1, z], "front", "i_emitter", "emitter", { name: "ME标准发信器", detail: "库存高位时停上游或报警", icon: "i_emitter" }, "sub");
	kit.line(
		"sub",
		[
			[-3, 0, z],
			[-3, 1, z]
		],
		"sub"
	);
	kit.line("main", lane(outbound, [Math.max(outbound[0], 5), 0, z + 3], z + 1, outbound[1]), "back", {
		name: "回送主网支线",
		detail: "GT 2710 正面接主网，关闭缓存模式、开启检查模式"
	});
	return mergeScenes(kit.scene(), machine);
}

interface PipeSpec {
	from: string;
	to: string;
	fluid: string;
	tier: LineKind;
	detail: string;
}

/** Machines in a row with fluid pipes between matching hatches. */
function rowScene(
	rigs: DeviceRig[],
	pipes: PipeSpec[],
	tanks: { id: string; name: string; detail: string; x: number; z?: number }[] = [],
	gap = 4
): Scene {
	const kit = new Kit();
	const scenes: Scene[] = [];
	const at = new Map<string, { rig: DeviceRig; origin: Vec3 }>();
	let x = 0;
	for (const [i, rig] of rigs.entries()) {
		const origin: Vec3 = [x, 0, 0];
		at.set(rig.device, { rig, origin });
		scenes.push(rigInScene(rig, origin, `m${i}:`));
		x += structureSize(rig.structure).width + gap;
	}
	const boxes = new Map<string, Vec3>();
	for (const tank of tanks) {
		const pos: Vec3 = [tank.x, 0, tank.z ?? 3];
		boxes.set(tank.id, pos);
		kit.box(pos, "o_stank", `tank:${tank.id}`, { name: tank.name, detail: tank.detail });
	}
	const end = (id: string, kind: "fluidIn" | "fluidOut", fluid: string): Vec3 => {
		const box = boxes.get(id);
		if (box) return kind === "fluidIn" ? [box[0], 1, box[2]] : [box[0], 0, box[2] + 1];
		const machine = at.get(id);
		if (!machine) throw new Error(`unknown pipe end ${id}`);
		return portOf(machine.rig, machine.origin, h => h.kind === kind && (h.label ?? "").split(" · ")[0] === fluid);
	};
	const lanes = Math.max(3, ...tanks.map(t => (t.z ?? 3) + 1));
	for (const [i, pipe] of pipes.entries()) {
		kit.line(pipe.tier, lane(end(pipe.from, "fluidOut", pipe.fluid), end(pipe.to, "fluidIn", pipe.fluid), lanes + i, i % 2), `pipe:${i}`, {
			name: `${pipe.fluid} · ${LINES[pipe.tier].name}`,
			detail: pipe.detail
		});
	}
	return mergeScenes(kit.scene(), ...scenes);
}

function pick(rigs: DeviceRig[], suffix: string): DeviceRig {
	const rig = rigs.find(r => r.device.endsWith(suffix));
	if (!rig) throw new Error(`missing device ${suffix}`);
	return rig;
}

/** Step 3: the self-supplied sodium persulfate loop with its hydrogen overflow. */
export function reagentScene(rigs: DeviceRig[]): Scene {
	const e1 = pick(rigs, "工业电解机-1号");
	const r1 = pick(rigs, "大型化学反应釜-1号");
	const r2 = pick(rigs, "大型化学反应釜-2号");
	const e2 = pick(rigs, "工业电解机-2号");
	const bath = pick(rigs, "工业化学浸洗机-1号");
	const tank = "制药储氢罐";
	const scene = rowScene(
		[e1, r1, r2, e2, bath],
		[
			{ from: e1.device, to: r1.device, fluid: "氧", tier: "crystal", detail: "27,000 L/批" },
			{ from: r1.device, to: r2.device, fluid: "硫酸", tier: "crystal", detail: "9,000 L/批" },
			{ from: r2.device, to: r1.device, fluid: "水", tier: "ender", detail: "中和回水闭环，首充 36,000 L" },
			{ from: e2.device, to: bath.device, fluid: "过硫酸钠", tier: "ender", detail: "每份粉碎矿 100 L" },
			{ from: e1.device, to: tank, fluid: "氢", tier: "crystal", detail: "2,000 L/批，汇入制药储氢罐" },
			{ from: e2.device, to: tank, fluid: "氢", tier: "crystal", detail: "2,000 L/批，汇入制药储氢罐" }
		],
		[{ id: tank, name: tank, detail: "优先供氟石氢洗，≥ 80% 溢流", x: 16, z: 4 }]
	);
	const kit = new Kit();
	kit.line(
		"pink",
		[
			[15, 0, 4],
			[12, 0, 4]
		],
		"toHydro",
		{ name: "氢 · 去氟石氢洗", detail: "优先供料，40k L/s 导管" }
	);
	kit.line(
		"crystal",
		[
			[17, 0, 4],
			[20, 0, 4]
		],
		"overflow",
		{ name: "氢 · 溢流回收管", detail: "≥ 80% 液位自动排往流体回收（氢），必装" }
	);
	kit.box([21, 0, 4], "o_stank", "recovery", { name: "流体回收（氢）", detail: "满罐溢流的终点" });
	return mergeScenes(kit.scene(), scene);
}

/** Steps 4 and 5: two isolated networks that only touch through interfaces. */
export function subnetScene(db: TopologyData, stage: string): Scene {
	const subnet = db.stages[stage].network.itemSubnet;
	if (!subnet) throw new Error(`${stage} has no item subnet`);
	const kit = new Kit();
	const faces = subnet.channels > 32 ? 2 : 1;
	kit.line(
		"dense",
		[
			[-2, 0, 3],
			[10, 0, 3]
		],
		"main",
		{ name: "主网干线", detail: `本环节占主网 ${subnet.mainChannels} 频道` }
	);
	// Inbound: main network writes into the subnet's blank interface.
	kit.line(
		"main",
		[
			[0, 0, 3],
			[0, 0, 2]
		],
		"inline",
		{ detail: "进料支线" }
	);
	kit.plate([0, 0, 2], "back", "i_storage_bus", "inbus", WRITE_BUS(`进料 · 复用${stage}矿典过滤卡，优先级 0`));
	kit.block([0, 0, 1], "meInterface", "inport", BLANK_PORT("子网进料口，配置槽留空"));
	kit.line(
		"sub",
		[
			[0, 0, 0],
			[8, 0, 0]
		],
		"sub",
		{ name: `${stage}子网线缆`, detail: `子网 ${subnet.channels} 频道，含终端 ${subnet.terminalChannels ?? subnet.channels}` }
	);
	// Return: the subnet writes back into the main network's blank interface.
	kit.plate([8, 0, 0], "front", "i_storage_bus", "outbus", WRITE_BUS(`回送 · 优先级 +10，精确选满 ${subnet.outgoing.length} 种`), "sub");
	kit.block([8, 0, 1], "meInterface", "outport", BLANK_PORT("主网回送口，配置槽留空"));
	kit.line(
		"main",
		[
			[8, 0, 2],
			[8, 0, 3]
		],
		"outline",
		{ detail: "回送支线" }
	);
	kit.block(
		[2, 1, 0],
		"meController",
		"controller",
		{ name: "子网 ME控制器", detail: `1 台，用 ${faces} 个致密面`, icon: "me_controller_lights" },
		{ decal: { face: "front", tex: ["me_controller_lights"] } }
	);
	kit.block([4, 1, 0], "meDrive", "drive", { detail: `只插 ${subnet.cells?.length ?? 3} 张分区存储元件，禁止未分区通用盘` });
	kit.cells([4, 1, 0], subnet.cells ?? []);
	if (subnet.gate) {
		kit.plate(
			[6, 1, 0],
			"front",
			"i_emitter",
			"emitter",
			{
				name: "ME标准发信器",
				detail: `${displayName(subnet.gate.item)} ≥ ${formatCount(subnet.gate.threshold)} 份时输出红石`,
				icon: "i_emitter"
			},
			"sub"
		);
		kit.line(
			"sub",
			[
				[6, 0, 0],
				[6, 1, 0]
			],
			"sub"
		);
		kit.box([10, 0, 0], "o_controller", "gated", {
			name: "机器控制覆盖板",
			detail: `装在${displayName(subnet.gate.target ?? subnet.gate.device ?? "门控设备")}上`
		});
		kit.line(
			"redstone",
			[
				[6, 1, 0],
				[6, 2, 0],
				[10, 2, 0],
				[10, 1, 0]
			],
			"gate",
			{ detail: `去${displayName(subnet.gate.target ?? subnet.gate.device ?? "门控设备")}的机器控制覆盖板` }
		);
	}
	kit.line(
		"fiber",
		[
			[-1, 0, 3],
			[-1, 0, 0],
			[0, 0, 0]
		],
		"fiber",
		{ detail: "从主网取电，不传频道" }
	);
	kit.line(
		"sub",
		[
			[2, 0, 0],
			[2, 0, -3]
		],
		"machines",
		{ name: "机器支线", detail: "每条普通支线不超过 8 频道" }
	);
	kit.line(
		"sub",
		[
			[6, 0, 0],
			[6, 0, -3]
		],
		"machines"
	);
	for (const [x, name, detail, tex] of [
		[2, "子网 GT 2718", "按清单精确选料", "o_me_in"],
		[6, "子网 GT 2710", "全部固体产物回子网", "o_me_out"]
	] as const) {
		kit.box([x, 0, -4], tex, `bus${x}`, { name, detail }, stage === MONO_STAGE ? "ems" : "chem");
	}
	return kit.scene();
}

/** Step 5: HF priority buffer and the shared water tank in front of the dissolver. */
export function bufferScene(): Scene {
	const kit = new Kit();
	const tower = (x: number, height: number, part: string, name: string, detail: string) => {
		for (let y = 0; y < height; y++) kit.box([x, y, 0], "o_stank", part, { name, detail });
	};
	const cover = (at: Vec3, part: string, detail: string) =>
		kit.plate(at, "back", "o_fluiddetector", part, { name: "流体探测覆盖板", detail, icon: "o_fluiddetector" });
	tower(0, 3, "hf", "HF 缓冲罐", "≥ 64,000 L，只收大化反 1 号的氢氟酸");
	cover([0, 2, 1], "hfcover", "正向，阈值 32,000 L，控制工业电解机 6 号进液");
	kit.line(
		"ender",
		[
			[-1, 1, 0],
			[-3, 1, 0]
		],
		"hfin",
		{ name: "氢氟酸 · 来自大化反 1 号", detail: "4,000 L/批" }
	);
	kit.line(
		"ender",
		[
			[0, 0, 1],
			[0, 0, 4]
		],
		"hf1",
		{ name: "氢氟酸 · 优先级 1", detail: "大化反 4 号 2,000 L、大化反 9 号 6,000 L，无条件直供" }
	);
	kit.line(
		"ender",
		[
			[1, 1, 0],
			[3, 1, 0],
			[3, 1, 4]
		],
		"hf2",
		{ name: "氢氟酸 · 优先级 2", detail: "工业电解机 6 号，余量 ≥ 32,000 L 才放行" }
	);
	tower(8, 4, "water", "氟碳镧铈供水总罐", "≥ 128,000 L，溶解罐与搅拌机 2 号只从这里抽水");
	cover([8, 1, 1], "wcover1", "反向，阈值 64,000 L，低于一半才补外水");
	cover([8, 3, 1], "wcover2", "正向，阈值 112,000 L，触发溢流");
	kit.line(
		"ender",
		[
			[7, 0, 0],
			[5, 0, 0]
		],
		"win1",
		{ name: "水 · 真空干燥炉 1 号回收", detail: "2,000 L/批，无条件排入，严禁直连溶解罐" }
	);
	kit.line(
		"ender",
		[
			[7, 2, 0],
			[6, 2, 0],
			[6, 2, 3]
		],
		"win2",
		{ name: "水 · 外部补水", detail: "低于 64,000 L 才开" }
	);
	kit.line(
		"crystal",
		[
			[8, 0, 1],
			[8, 0, 4]
		],
		"wout",
		{ name: "水 · 去溶解罐 1 号", detail: "HV 64,000 L 与 LV 16,000 L 两只水仓" }
	);
	kit.line(
		"crystal",
		[
			[9, 3, 0],
			[11, 3, 0],
			[11, 0, 0]
		],
		"wover",
		{ name: "水 · 溢流", detail: "≥ 112,000 L 排往流体回收（水）" }
	);
	return kit.scene();
}

/** Step 6: three isolated crates between their subnet and the read-only bus. */
export function crateScene(): Scene {
	const kit = new Kit();
	const items = ["洗净的方铅矿矿石", "洗净的闪锌矿矿石", "洗净的锂云母矿石"];
	kit.line(
		"sub",
		[
			[-2, 0, 2],
			[8, 0, 2]
		],
		"sub",
		{ name: "洗净矿专存子网线缆", detail: "免控制器，共 8 频道" }
	);
	for (const [i, item] of items.entries()) {
		const x = i * 3;
		kit.box([x, 0, 0], "o_schest", `crate${i}`, { name: `${i + 1} 号箱 · 超级箱`, detail: item });
		kit.line(
			"sub",
			[
				[x, 0, 2],
				[x, 0, 1]
			],
			"sub"
		);
		kit.plate(
			[x, 0, 1],
			"back",
			"i_storage_bus",
			`bus${i}`,
			{ name: "ME存储总线 · 双向", detail: `单物品白名单：${item}`, icon: "i_storage_bus" },
			"sub"
		);
		kit.line(
			"sub",
			[
				[x + 1, 0, 2],
				[x + 1, 1, 2]
			],
			"sub"
		);
		kit.plate(
			[x + 1, 1, 2],
			"front",
			"i_emitter",
			`emitter${i}`,
			{ name: "ME标准发信器", detail: `${item}达到 80% 时报警`, icon: "i_emitter" },
			"sub"
		);
	}
	kit.block([-3, 0, 2], "meInterface", "inport", BLANK_PORT("接主网只写 ME存储总线"));
	kit.plate([-4, 0, 2], "right", "i_storage_bus", "inbus", WRITE_BUS("洗净矿专存矿典过滤卡，优先级 0"));
	kit.line(
		"main",
		[
			[-4, 0, 2],
			[-4, 0, 5],
			[10, 0, 5]
		],
		"main",
		{ detail: "主网线缆，与子网分开走线" }
	);
	kit.block([9, 0, 2], "meInterface", "outport", BLANK_PORT("供主网只读取料"));
	kit.plate([10, 0, 2], "left", "i_storage_bus", "readbus", {
		name: "ME存储总线 · 只读",
		detail: "只选洗净的方铅矿矿石与洗净的闪锌矿矿石",
		icon: "i_storage_bus"
	});
	kit.line(
		"main",
		[
			[10, 0, 2],
			[10, 0, 5]
		],
		"main"
	);
	kit.line(
		"fiber",
		[
			[-4, 0, 3],
			[-2, 0, 3],
			[-2, 0, 2]
		],
		"fiber",
		{ detail: "只传电，不传频道" }
	);
	return kit.scene();
}

/** Step 6: leaching, cementation and electrolysis. */
export function indiumScene(indium: DeviceRig[], electro: DeviceRig[]): Scene {
	const r1 = pick(indium, "大型化学反应釜-1号");
	const r2 = pick(indium, "大型化学反应釜-2号");
	const e1 = pick(electro, "工业电解机-1号");
	return rowScene(
		[r1, r2, e1],
		[
			{ from: r1.device, to: r2.device, fluid: "铟富集溶液", tier: "pink", detail: "72,000 L/批，两端仓容 ≥ EV 128k" },
			{ from: r2.device, to: e1.device, fluid: "铅锌溶液", tier: "crystal", detail: "72,000 L/批，电解每批取 8,000 L" }
		]
	);
}

const STORES: Record<string, [string, string][]> = {
	洗净矿专存: [
		["o_schest", "方铅矿"],
		["o_schest", "闪锌矿"],
		["o_schest", "锂云母"]
	],
	[STOCK_STAGE]: [
		["o_qchest", "石头粉"],
		["o_schest", "试剂抽屉"]
	],
	异常检查: [["o_schest", "投料缓冲箱"]]
};

/** Step 7: every machine of the line on one floor, grouped by the lanes of the home blueprint. */
export function overviewScene(db: TopologyData, graphs: GraphsData): Scene {
	const scenes: Scene[] = [];
	const kit = new Kit();
	const pitch = { x: 8, z: 10 };
	let z = 0;
	for (const stages of db.lanes) {
		let x = 0;
		let depth = 0;
		for (const stage of stages) {
			if (!db.stages[stage]) continue;
			const rigs = stageRigs(db, graphs, stage).flatMap(rig => Array.from({ length: rig.device.includes("1.1–1.3") ? 3 : 1 }, () => rig));
			const cols = rigs.length > 12 ? 9 : rigs.length > 4 ? 4 : Math.max(1, rigs.length);
			const single = { name: stage, detail: rigs.length ? `${rigs.length} 台设备` : "库存与缓冲", url: `unit/${stage}` };
			for (const [i, rig] of rigs.entries()) {
				const origin: Vec3 = [x + (i % cols) * pitch.x, 0, z - Math.floor(i / cols) * pitch.z];
				scenes.push(machineScene(rig.structure, { hatches: rig.hatches, origin, prefix: `${stage}:`, single }));
			}
			for (const [i, [icon]] of (STORES[stage] ?? []).entries()) kit.box([x + i * 2, 0, z], icon, `${stage}:machine`, { ...single, icon });
			x += cols * pitch.x + 3;
			depth = Math.max(depth, Math.ceil(Math.max(1, rigs.length) / cols));
		}
		z -= depth * pitch.z + 3;
	}
	const merged = mergeScenes(...scenes, kit.scene());
	// One entry per stage; block totals would only add noise here.
	return { voxels: merged.voxels, parts: merged.parts.map(p => ({ ...p, count: 1 })) };
}

export { ELECTRO_STAGE, INDIUM_STAGE, PS_STAGE, STRUCTURES };
