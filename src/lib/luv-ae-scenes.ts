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
	structureDef,
	structureOf,
	structureSize,
	type BlockId,
	type BlockLook,
	type Face,
	type HatchSpec,
	type Scene,
	type ScenePart,
	type Skin,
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
	controllerDetail?: string;
}

/** Fluids placed on the blast furnace's top layer (GT5U 5.09.54.265 accepts any output hatch on top). */
const TOP_FLUIDS = new Set(["一氧化碳", "二氧化碳", "二氧化硫", "氟"]);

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

/** Ore feeds picked by name on a manual stocking bus alongside or without an automatic bus. */
const BULK_ITEMS: Record<string, string[]> = {
	酸氢浸洗: ["粉碎的氟石（F）矿石", "洗净的锂云母矿石"],
	油砂处理: ["粗油砂矿石"],
	副粉离心: ["沥青铀矿", "深渊铁粉"],
	脱水: ["铈硅石粉", "氟碳铈矿粉", "硅铍钇矿（Ce）粉", "硅铍钇矿（Y）粉", "硫砷铱粉", "莱普生石粉", "锗铀钇矿粉", "钛铌铅钠石粉", "钛锆钍矿粉"]
};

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
	const owned = new Set(refs);
	const pad2 = (n: number) => String(n).padStart(2, "0");
	const meta = structureDef(structure).meta;
	const stepCircuit = [
		...db.mono.steps.map(s => [`mono:${s.line}`, s.setup?.circuit] as const),
		...db.bast.steps.map(s => [`bast:${s.line}`, s.setup?.circuit] as const),
		...db.ps.steps.map(s => [`ps:${s.line}`, s.setup?.circuit] as const),
		...db.indium.steps.map(s => [`indium:${s.line}`, s.setup?.circuit] as const)
	].find(([ref, c]) => owned.has(ref) && c != null)?.[1];
	if (structureSize(structure).height === 1) {
		if (stepCircuit != null) rig.controllerDetail = `GT ${meta} · 机身电路格放实体编程电路 ${pad2(stepCircuit)} 号（单方块，0 AE 频道）`;
		return rig;
	}

	const edges = graphEdgesWithLoops(model);
	const fluidsIn = new Set(edges.filter(e => e.kind === "pipe" && e.dst === node.id).map(e => e.label));
	const fluidsOut = new Set(edges.filter(e => e.kind === "pipe" && e.src === node.id).map(e => e.label));
	const plan = stage.network.reactors?.find(p => p.device === node.id);
	const paintOf = (fluid: string) => plan?.groups.find(g => g.fluids.includes(fluid))?.paint;
	const storage = stage.network.storage ?? "";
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
					group.circuit ? `虚拟电路 ${pad2(group.circuit)} 号` : "",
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
		const fromInterface = model.edges.find(e => e.src === "interface" && e.kind === "item" && e.dst === node.id);
		const allSteps = [...db.mono.steps, ...db.bast.steps, ...db.ps.steps, ...db.indium.steps];
		const ownedSteps = allSteps.filter(
			s => owned.has(`mono:${s.line}`) || owned.has(`bast:${s.line}`) || owned.has(`ps:${s.line}`) || owned.has(`indium:${s.line}`)
		);
		const ownedStepInputs = ownedSteps.flatMap(s => s.inputs);
		const inboundNames = new Set(inbound.filter(e => !direct(e)).map(e => e.name));
		const bulkIn =
			!node.general && fromInterface
				? tr.bulk
						.filter(e => e.target === host && e.via === "主网分拣")
						.flatMap(e =>
							e.items.flatMap(i => {
								const item = db.routes.items[i];
								if (inboundNames.has(item.name)) return [];
								const matchedInput = ownedStepInputs.find(m => m.id === item.id);
								if (inbound.length && !matchedInput) return [];
								return [matchedInput?.qty ? `${item.name} ×${formatCount(matchedInput.qty)}` : item.name];
							})
						)
				: [];
		const extraBulkElectro =
			host === ELECTRO_STAGE && node.id === "电解-工业电解机-2号"
				? db.routes.items
						.filter(it => it.to === ELECTRO_STAGE && !inboundNames.has(it.name) && !bulkIn.some(b => b.startsWith(it.name)))
						.map(it => `${it.name} ×${it.batch}`)
				: [];
		const listed = subnet ? [subnet.label] : [...inbound.filter(e => !direct(e)).map(e => e.name), ...bulkIn, ...extraBulkElectro];
		if (
			listed.length ||
			(node.general && storage.includes("手动 GT 2718") && !storage.includes("GT 2711")) ||
			(node.general && /1× GT 2718/.test(storage))
		) {
			const allItems = [...new Set([...(stage.samples ?? []), ...(BULK_ITEMS[host] ?? []), ...listed].map(displayName))];
			if (allItems.length > 16 && storage.includes("2× 手动 GT 2718")) {
				add({ kind: "meIn", name: `子网${HATCHES.meIn.name}（1/2）`, label: allItems.slice(0, 16).join("、") });
				add({ kind: "meIn", name: `子网${HATCHES.meIn.name}（2/2）`, label: allItems.slice(16).join("、") });
			} else {
				add({ kind: "meIn", name: `子网${HATCHES.meIn.name}`, label: allItems.join("、") });
			}
		}
		// Cross-stage recipes hosted here whose solid input arrives from another stage's isolated AE subnet (e.g. Bastnasite on Monazite Digester).
		const crossSubnetByStage = new Map<string, string[]>();
		for (const ref of owned) {
			const ownerStage = tr.nodes[ref]?.stage;
			if (!ownerStage || ownerStage === host || !db.stages[ownerStage]?.network.itemSubnet) continue;
			const step = ownedSteps.find(s => `${ownerStage === MONO_STAGE ? "mono" : "bast"}:${s.line}` === ref);
			for (const input of step?.inputs.filter(m => !m.fluid) ?? []) {
				if (drawn.some(e => e.dst === ref && e.id === input.id) || inbound.some(e => e.dst === ref && e.id === input.id)) continue;
				const bucket = crossSubnetByStage.get(ownerStage) ?? [];
				bucket.push(input.name);
				crossSubnetByStage.set(ownerStage, bucket);
			}
		}
		for (const [ownerStage, crossItems] of crossSubnetByStage) {
			const shortStage = ownerStage === BAST_STAGE ? "氟碳" : ownerStage.replace(/处理$/, "");
			add({ kind: "meIn", name: `${shortStage}子网${HATCHES.meIn.name}`, label: list(crossItems) });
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
		const top = structure === "ebf" && TOP_FLUIDS.has(fluid);
		add({ kind: "fluidOut", name: tanks ? `输出仓（${tanks.out}）` : undefined, label: `${displayName(fluid)}${top ? " · 顶层" : ""}`, top });
	}

	// Circuit guidance for every multiblock that requires a programmed circuit.
	if (plan?.controller === null) {
		const circGroups = plan.groups.filter(g => g.circuit != null);
		const colored = circGroups.some(g => g.paint !== "无色");
		const desc = colored
			? circGroups.map(g => `${g.paint.replace(/色$/, "")} ${pad2(g.circuit!)}`).join(" / ")
			: `无色 ${circGroups.map(g => pad2(g.circuit!)).join(" / ")}`;
		rig.controllerDetail = `GT ${meta} · 控制器格留空（${colored ? "" : "开启输入分离，"}电路设在${desc} 输入总线虚拟槽）`;
	} else {
		const circuit = plan?.controller ?? stepCircuit ?? undefined;
		if (circuit != null) {
			const nn = pad2(circuit);
			const meIn = rig.hatches.find(h => h.kind === "meIn" && !h.label?.includes("选配")) ?? rig.hatches.find(h => h.kind === "meIn");
			const hasInputBus = rig.hatches.some(h => h.kind === "meIn" || h.kind === "itemIn");
			if (meIn) {
				if (!meIn.label?.includes("虚拟电路")) meIn.label = meIn.label ? `虚拟电路 ${nn} 号 · ${meIn.label}` : `虚拟电路 ${nn} 号`;
				rig.controllerDetail = `GT ${meta} · 设 ${nn} 号电路（推荐在 GT 2718 虚拟电路格设，或控制器格放实体编程电路）`;
			} else if (!hasInputBus) {
				rig.controllerDetail = `GT ${meta} · 控制器物品格放实体编程电路 ${nn} 号（或另挂输入总线（ULV）（GT 70）设虚拟电路）`;
			}
		}
	}
	return rig;
}

export function rigScene(rig: DeviceRig): Scene {
	return machineScene(rig.structure, { hatches: rig.hatches, controllerDetail: rig.controllerDetail });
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
type Rect = NonNullable<Skin["px"]>;

/** AE textures have holes in game too; the fluix block behind them keeps boxes closed. */
const fluix = (tex: string) => `me_fluix+${tex}`;

/** Terminal screen; the three light layers take the tints AE uses for uncoloured cable. */
const TERMINAL_FRONT = "me_drive_side+ae_term_colored*#895ca8+ae_term_dark*#1b2344+ae_term_bright*#dabdef";

/** Cable widths from the collision boxes of Applied Energistics rv3-beta-1095. */
const CABLES = {
	main: { tex: fluix("ae_covered_main"), width: 6 * PX, name: "主网线缆", icon: "ae_covered_main" },
	dense: { tex: fluix("ae_dense_main"), width: 10 * PX, name: "主网 ME致密智能线缆", icon: "ae_dense_main" },
	sub: { tex: fluix("ae_covered_sub"), width: 6 * PX, name: "子网线缆", icon: "ae_covered_sub" }
} as const;

/** Conduits as set up by EnderIO 2.10.51 with the pack's `conduitScale=0.6`. */
const CONDUITS = {
	redstone: { tex: "p_redstone_tx+p_redstone", core: "p_redstone_core_on", name: "绝缘红石导管" },
	ender: { tex: "p_ender", core: "p_ender_core", name: "末影流体导管" },
	crystal: { tex: "p_crystal", core: "p_crystal_core", name: "晶化合金末影流体导管" },
	pink: { tex: "p_pink", core: "p_pink_core", name: "晶化粉红史莱姆末影流体导管" },
	item: { tex: "p_item", core: "p_item_core", name: "物品导管" }
} as const;
const CONDUIT = { width: 0.18, core: 0.21, repeat: 0.5, plate: 9 * PX, neck: 6 * PX, thick: 0.03 };

type CableKind = keyof typeof CABLES;
type ConduitKind = keyof typeof CONDUITS;
const isCable = (kind: CableKind | ConduitKind): kind is CableKind => kind in CABLES;

const FACES = Object.keys(FACE_NORMALS) as Face[];
const AE_BLOCKS = new Set<BlockId>(["meController", "meInterface", "meDrive"]);
const AE_HATCHES = new Set(["o_me_in", "o_me_out"]);

const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cellKey = (p: Vec3) => p.join();
const flip = (face: Face) => FACES.find(f => FACE_NORMALS[f].every((c, i) => c === 0 - FACE_NORMALS[face][i])) ?? face;
/** Direction from one point to another on the same axis. */
const heading = (a: Vec3, b: Vec3): Face => FACES.find(f => FACE_NORMALS[f].every((c, i) => c === Math.sign(b[i] - a[i]))) ?? "front";

/** Square bar inside a cell, from `from` to `to` blocks away from the cell centre towards `face`. */
function bar(cell: Vec3, face: Face, width: number, from: number, to: number): Pick<Voxel, "at" | "size"> {
	const n = FACE_NORMALS[face];
	const at = cell.map((v, axis) => v + 0.5 + (n[axis] === 0 ? -width / 2 : n[axis] > 0 ? from : -to)) as Vec3;
	return { at, size: n.map(c => (c === 0 ? width : to - from)) as Vec3 };
}

interface Run {
	kind: CableKind | ConduitKind;
	points: Vec3[];
	part: string;
}

class Kit {
	private voxels: Voxel[] = [];
	private parts = new Map<string, ScenePart>();
	private runs: Run[] = [];
	/** Cell faces taken by an AE part or a cover, with the cover's thickness. */
	private taken = new Map<string, number>();

	/** List a part. Lines and assemblies are listed once, blocks are counted. */
	private list(part: string, info: PartInfo, count = false) {
		const seen = this.parts.get(part);
		if (!seen) this.parts.set(part, { key: part, ...info, count: 1 });
		else if (count) seen.count++;
	}

	private add(part: string, shape: Pick<Voxel, "at" | "size">, look: Omit<Voxel, "at" | "size" | "part">) {
		this.voxels.push({ ...shape, ...look, part });
	}

	block(at: Vec3, block: BlockId, part: string, info: Partial<PartInfo> = {}, extra: Partial<Voxel> = {}) {
		const look: BlockLook = BLOCKS[block];
		this.voxels.push({ at, block, part, ...extra });
		this.list(part, { name: look.name, icon: look.front ?? look.tex, ...info }, true);
	}

	/** A machine-hull block with a decal, used for super chests and fluid tanks. */
	box(at: Vec3, decal: string, part: string, info: Partial<PartInfo> & { name: string }, hull: BlockId = "hullHv", face: Face = "front") {
		this.block(at, hull, part, { icon: decal, ...info }, { decal: { face, tex: [decal] } });
	}

	/** Cable or conduit between cell centres. Consecutive points must differ on one axis only. */
	line(kind: CableKind | ConduitKind, points: Vec3[], part: string, info: Partial<PartInfo> = {}) {
		this.runs.push({ kind, points, part });
		const { name } = isCable(kind) ? CABLES[kind] : CONDUITS[kind];
		this.list(part, { name, icon: isCable(kind) ? CABLES[kind].icon : CONDUITS[kind].core, ...info });
	}

	/**
	 * An AE part on `face` of a cable cell. Boxes are `[width, from, to]` in pixels, measured from the cell centre;
	 * the block face is at 8 and the surface of a normal cable at 3.
	 */
	part(kind: "storage" | "import" | "emitter" | "terminal", at: Vec3, face: Face, part: string, info: PartInfo) {
		this.list(part, info);
		this.taken.set(`${cellKey(at)}|${face}`, 0);
		const put = (width: number, from: number, to: number, side: Rect, end: Skin, tail: Skin, sides: string, upright = false) =>
			this.add(part, bar(at, face, width * PX, from * PX, to * PX), {
				skin: { toward: face, side: { tex: sides, px: side, upright }, end, tail }
			});
		const back = fluix("ae_storage_back");
		if (kind === "storage") {
			const sides = fluix("ae_storage_sides");
			put(6, 3, 6, [12, 5, 15, 11], { tex: back, px: [5, 5, 11, 11] }, { tex: back, px: [5, 5, 11, 11] }, sides);
			put(12, 6, 7, [14, 2, 15, 14], { tex: back, px: [2, 2, 14, 14] }, { tex: back, px: [2, 2, 14, 14] }, sides);
			put(10, 7, 8, [15, 3, 16, 13], { tex: fluix("i_storage_bus"), px: [3, 3, 13, 13] }, { tex: back, px: [3, 3, 13, 13] }, sides);
		} else if (kind === "import") {
			const sides = fluix("ae_import_sides");
			const plate: Skin = { tex: fluix("ae_monitor_back"), px: [3, 3, 13, 13] };
			put(6, 3, 6, [12, 5, 15, 11], plate, plate, sides);
			put(10, 6, 8, [14, 3, 16, 13], { tex: fluix("i_import_bus"), px: [3, 3, 13, 13] }, plate, sides);
		} else if (kind === "terminal") {
			const plate: Skin = { tex: fluix("ae_monitor_back"), px: [2, 2, 14, 14] };
			const sides = fluix("ae_monitor_sides");
			put(6, 3, 6, [14, 5, 16, 11], plate, plate, sides);
			put(12, 6, 8, [14, 2, 16, 14], { tex: TERMINAL_FRONT, px: [2, 2, 14, 14] }, plate, sides);
		} else {
			const base: Skin = { tex: fluix("ae_monitor_back"), px: [3, 3, 7, 5] };
			put(4, 3, 5, [14, 6, 16, 10], base, base, fluix("ae_monitor_sides"));
			this.torch(part, at, face, 3, 8);
		}
	}

	/** Lit redstone torch: a two-pixel stick and its glowing head, `from` to `to` pixels from the cell centre. */
	private torch(part: string, cell: Vec3, face: Face, from: number, to: number) {
		const tex = "mc_redstone_torch_on";
		const tip: Skin = { tex, px: [7, 6, 9, 8] };
		this.add(part, bar(cell, face, 2 * PX, from * PX, to * PX), {
			skin: { toward: face, side: { tex, px: [7, 6, 9, 6 + to - from], upright: true }, end: tip }
		});
		// The head's red halo, which the game draws as two crossed planes.
		this.add(part, bar(cell, face, 2.8 * PX, (to - 1.9) * PX, (to - 0.1) * PX), {
			skin: { toward: face, side: { tex, px: [6, 6, 10, 8], upright: true }, end: tip }
		});
	}

	/** GregTech cover: a full-face plate one pixel thick on `face` of a block. It never touches a cable. */
	cover(block: Vec3, face: Face, tex: string, part: string, info: PartInfo) {
		this.list(part, info);
		this.taken.set(`${cellKey(plus(block, FACE_NORMALS[face]))}|${flip(face)}`, PX);
		const hull = BLOCKS.hullHv.tex;
		this.add(part, bar(block, face, 1, 0.5, 0.5 + PX), {
			skin: { toward: face, side: { tex: hull, px: [15, 0, 16, 16] }, end: { tex: `${hull}+${tex}` }, tail: { tex: hull } }
		});
	}

	/** Redstone comparator: a two-pixel slab with two torches at the back and a short one in front. */
	comparator(at: Vec3, part: string, info: PartInfo) {
		this.list(part, info);
		const stone: Skin = { tex: "mc_stone_slab" };
		this.add(
			part,
			{ at, size: [1, 2 * PX, 1] },
			{
				skin: {
					toward: "top",
					side: { tex: "mc_stone_slab", px: [0, 14, 16, 16], upright: true },
					end: { tex: "mc_comparator_on" },
					tail: stone
				}
			}
		);
		for (const [x, z, top] of [
			[-3, 4, -1],
			[3, 4, -1],
			[0, -5, -2]
		])
			this.torch(part, [at[0] + x * PX, at[1], at[2] + z * PX], "top", -6, top);
	}

	/**
	 * Quartz fibre on the side of a main cable. It carries power to the subnet cable in the next cell,
	 * which reaches out to meet it; the two networks stay separate.
	 */
	fiber(cell: Vec3, face: Face, main: "main" | "dense", part: string, info: PartInfo) {
		this.list(part, info);
		const from = CABLES[main].width / 2;
		const to = from + 6 * PX;
		const glass: Skin = { tex: "me_drive_side*#d5efff+ae_quartz_frame+ae_quartz_glass" };
		this.add(part, bar(cell, face, 4 * PX, from, to), { skin: { toward: face, side: glass } });
		const { width, tex } = CABLES.sub;
		this.add(part, bar(cell, face, width, to, 1 - width / 2), {
			skin: { toward: face, side: { tex, px: [0, 5, 16, 11], tile: "cell" }, end: { tex, px: [5, 5, 11, 11] } }
		});
	}

	/** Storage cells in a drive: one coloured strip per cell, sitting in the slots of the drive's front texture. */
	cells(at: Vec3, cells: Pick<SubnetCellSpec, "label" | "items" | "equalDistribution">[]) {
		const tints = ["#f9e2af", "#a6e3a1", "#89dceb", "#f5c2e7"];
		for (const [i, cell] of cells.entries()) {
			const part = `cell${i + 1}`;
			const pos: Vec3 = [at[0] + (i % 2 ? 9 : 2) * PX, at[1] + (13 - 3 * Math.floor(i / 2)) * PX, at[2] + 1];
			this.add(part, { at: pos, size: [5 * PX, 2 * PX, PX / 2] }, { tex: "metal", tint: tints[i % tints.length] });
			this.list(part, {
				name: displayName(cell.label),
				detail: `${list(cell.items)}${cell.equalDistribution ? " · 配均等分配卡" : ""}`,
				icon: "i_cell16k"
			});
		}
	}

	private cableSkin(kind: CableKind, toward: Face): Pick<Voxel, "skin"> {
		const { tex } = CABLES[kind];
		if (kind === "dense") return { skin: { toward, side: { tex, px: [3, 3, 13, 13], tile: 10 * PX } } };
		return { skin: { toward, side: { tex, px: [0, 5, 16, 11], tile: "cell" }, end: { tex, px: [5, 5, 11, 11] } } };
	}

	/** Cables, thickest first: a thinner one stops at the surface of the line it branches from. */
	private drawCables(blocks: Map<string, Voxel>) {
		const cables = this.runs
			.filter((run): run is Run & { kind: CableKind } => isCable(run.kind))
			.sort((a, b) => CABLES[b.kind].width - CABLES[a.kind].width);
		const drawn: { a: Vec3; b: Vec3; half: number }[] = [];
		const nodes = new Set<string>();
		const tapped = new Set<string>();
		for (const { kind, points, part } of cables) {
			const half = CABLES[kind].width / 2;
			const joint = (p: Vec3) => drawn.find(({ a, b }) => p.every((v, i) => v >= Math.min(a[i], b[i]) && v <= Math.max(a[i], b[i])))?.half;
			const inset = points.map(p => joint(p) ?? half);
			for (const [i, p] of points.entries()) {
				if (nodes.has(cellKey(p)) || joint(p) !== undefined) continue;
				nodes.add(cellKey(p));
				const { tex } = CABLES[kind];
				const px: Rect = kind === "dense" ? [3, 3, 13, 13] : [5, 5, 11, 11];
				this.add(part, bar(p, i ? heading(points[i - 1], p) : "front", half * 2, -half, half), {
					skin: { toward: "front", side: { tex, px } }
				});
			}
			const own: typeof drawn = [];
			for (let i = 1; i < points.length; i++) {
				const [a, b] = [points[i - 1], points[i]];
				const face = heading(a, b);
				const length = a.reduce((sum, v, axis) => sum + Math.abs(b[axis] - v), 0);
				this.add(part, bar(a, face, half * 2, inset[i - 1], length - inset[i]), this.cableSkin(kind, face));
				own.push({ a, b, half });
				// Cables reach out to every AE block they pass, unless a bus already sits on that side.
				for (let step = 0; step <= length; step++) {
					const cell = a.map((v, axis) => v + FACE_NORMALS[face][axis] * step) as Vec3;
					for (const side of FACES) {
						const key = `${cellKey(cell)}|${side}`;
						const next = blocks.get(cellKey(plus(cell, FACE_NORMALS[side])));
						const accepts =
							next?.block &&
							(AE_BLOCKS.has(next.block) || (next.decal?.face === flip(side) && next.decal.tex.some(t => AE_HATCHES.has(t))));
						if (!accepts || tapped.has(key) || this.taken.has(key)) continue;
						tapped.add(key);
						this.add(part, bar(cell, side, half * 2, half, 0.5), this.cableSkin(kind, side));
					}
				}
			}
			drawn.push(...own);
		}
	}

	private drawConduits(blocks: Map<string, Voxel>) {
		const conduits = this.runs.filter((run): run is Run & { kind: ConduitKind } => !isCable(run.kind));
		for (const [index, { kind, points, part }] of conduits.entries()) {
			const { tex, core } = CONDUITS[kind];
			// Conduits that share a cell differ by a hair so that their faces do not flicker.
			const grow = (index % 6) * 0.0015;
			const width = CONDUIT.width + grow;
			const half = (CONDUIT.core + grow) / 2;
			const tube = (cell: Vec3, face: Face, from: number, to: number) =>
				this.add(part, bar(cell, face, width, from, to), { skin: { toward: face, side: { tex, tile: CONDUIT.repeat }, end: { tex: core } } });
			for (const p of points) this.add(part, bar(p, "front", half * 2, -half, half), { skin: { toward: "front", side: { tex: core } } });
			for (let i = 1; i < points.length; i++) {
				const [a, b] = [points[i - 1], points[i]];
				const length = a.reduce((sum, v, axis) => sum + Math.abs(b[axis] - v), 0);
				tube(a, heading(a, b), half, length - half);
			}
			const last = points.length - 1;
			for (const [cell, outward] of [
				[points[0], heading(points[1], points[0])],
				[points[last], heading(points[last - 1], points[last])]
			] as const) {
				const face = this.socket(blocks, cell, outward);
				if (!face) continue;
				const cover = this.taken.get(`${cellKey(cell)}|${face}`) ?? 0;
				const end = 0.5 - cover;
				const { plate, neck, thick } = CONDUIT;
				tube(cell, face, half, end - 2 * thick);
				const metal = { skin: { toward: face, side: { tex: "p_connector" } } };
				this.add(part, bar(cell, face, neck + grow, end - 2 * thick, end - thick), metal);
				// On a cover the wide plate would hide the very thing the cover is recognised by.
				this.add(part, bar(cell, face, (cover ? neck : plate) + grow, end - thick, end), metal);
			}
		}
	}

	/** Side on which a conduit end plugs in: a cover, then a hatch or tank facing it, then whatever lies ahead, below or beside. */
	private socket(blocks: Map<string, Voxel>, cell: Vec3, outward: Face): Face | undefined {
		const near = (face: Face) => blocks.get(cellKey(plus(cell, FACE_NORMALS[face])));
		const covered = FACES.find(face => this.taken.get(`${cellKey(cell)}|${face}`));
		if (covered) return covered;
		const facing = FACES.find(face => {
			const decal = near(face)?.decal;
			return decal?.face === flip(face) && !decal.tex.some(t => AE_HATCHES.has(t)) && decal.tex.some(t => t.startsWith("o_"));
		});
		return facing ?? [outward, "bottom" as const, ...FACES].find(face => near(face));
	}

	/** Finish the drawing. Lines may plug into blocks of `others`, which are listed after the kit's own parts. */
	scene(...others: Scene[]): Scene {
		const blocks = new Map<string, Voxel>();
		for (const voxel of [...this.voxels, ...others.flatMap(s => s.voxels)]) if (voxel.block && !voxel.size) blocks.set(cellKey(voxel.at), voxel);
		this.drawCables(blocks);
		this.drawConduits(blocks);
		return mergeScenes({ voxels: this.voxels, parts: [...this.parts.values()] }, ...others);
	}
}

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
const FIBER: PartInfo = { name: "石英纤维", detail: "夹在两网线缆之间，只传电，不传频道", icon: "i_fiber" };
const BLANK_PORT = (detail: string): PartInfo => ({ name: "空白 ME接口", detail, icon: "me_interface" });

/** Step 1: controller faces, feed box and the write-only bridge pattern reused by every stage. */
export function hubScene(): Scene {
	const kit = new Kit();
	kit.block(
		[0, 1, 0],
		"meController",
		"controller",
		{ name: "主网 ME控制器", detail: "推荐接 3 个致密面，共 96 频道，已用 53", icon: "me_controller_lights" },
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
		{
			name: "致密面 1 · 分拣、只读与投料",
			detail: "22 频道（含成品归仓矿典过滤卡与 3 件实物白名单 2 只只写总线、1 只只读总线、1 只垃圾桶只写总线与新增脱水只写总线）"
		}
	);
	kit.line(
		"dense",
		[
			[0, 2, 0],
			[0, 3, 0],
			[4, 3, 0]
		],
		"face2",
		{ name: "致密面 2 · 主网取料总线", detail: "11 频道，接 11 只主网 GT 2718" }
	);
	kit.line(
		"dense",
		[
			[-1, 1, 0],
			[-4, 1, 0]
		],
		"face3",
		{ name: "致密面 3 · 回送主网", detail: "20 频道，接 18 只 GT 2710 与 2 个空白 ME接口" }
	);
	// Feed box with its redstone interlock.
	kit.box([-3, 0, 3], "o_schest", "feed", { name: "投料缓冲箱", detail: "未匹配物留在箱里，不设兜底总线" });
	kit.part("import", [-2, 0, 3], "left", "import", {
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
	kit.comparator([-3, 0, 4], "comparator", { name: "红石比较器", detail: "贴投料缓冲箱，读取箱体格满率", icon: "mc_comparator_on" });
	kit.block([-4, 0, 4], "redstoneLamp", "alarm", { name: "报警灯 · 红石灯", detail: "格满率 ≥ 50% 点亮，同时停矿机" });
	kit.line(
		"redstone",
		[
			[-4, 0, 5],
			[-2, 0, 5],
			[-2, 0, 4],
			[-2, 0, 3.3]
		],
		"interlock",
		{ detail: "把满箱信号送到 ME输入总线的红石卡" }
	);
	kit.part("terminal", [5, 1, 1], "front", "terminal", { name: "ME终端", detail: "维护用，1 频道", icon: "i_terminal" });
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
		kit.part("storage", [cell, 0, 3], "front", `bus${i}`, WRITE_BUS(`${stage} · 装矿典过滤卡，优先级 0`));
		kit.block([cell, 0, 4], "meInterface", `port${i}`, BLANK_PORT(`${stage}子网入口，配置槽留空`));
		kit.line(
			"sub",
			[
				[cell + 1, 0, 2],
				[cell + 1, 0, 5],
				[cell, 0, 5],
				[cell, 0, 7]
			],
			`sub${i}`,
			{ name: `${stage}子网线缆`, detail: "与主网线缆互不相连" }
		);
		kit.fiber([cell, 0, 2], "right", "main", `fiber${i}`, FIBER);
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
	kit.part("storage", [-4, 0, z + 2], "back", "bus", WRITE_BUS(`${stage} · 装矿典过滤卡，优先级 0`));
	kit.block([-4, 0, z + 1], "meInterface", "port", BLANK_PORT("子网入口，配置槽留空"));
	kit.line("sub", [[-4, 0, z], ...lane([-4, 0, z], inbound, z, 0).slice(1)], "sub", { detail: "免控制器，用石英纤维取电" });
	kit.fiber([-5, 0, z + 3], "back", "dense", "fiber", FIBER);
	kit.line(
		"sub",
		[
			[-4, 0, z],
			[-5, 0, z],
			[-5, 0, z + 2]
		],
		"sub"
	);
	kit.block([-4, 1, z], "meDrive", "drive", { detail: "插 16k-ME存储元件作本地缓存" });
	kit.cells([-4, 1, z], [{ label: "16k-ME存储元件", items: ["本环节待加工物料"] }]);
	kit.part("emitter", [-3, 1, z], "front", "emitter", { name: "ME标准发信器", detail: "库存高位时停上游或报警", icon: "i_emitter" });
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
	return kit.scene(machine);
}

interface PipeSpec {
	from: string;
	to: string;
	fluid: string;
	/** Conduits carry fluids unless the tier is `item`. */
	tier: ConduitKind;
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
	const end = (id: string, kind: HatchSpec["kind"], fluid: string): Vec3 => {
		const box = boxes.get(id);
		if (box) return kind === "fluidIn" ? [box[0], 1, box[2]] : [box[0], 0, box[2] + 1];
		const machine = at.get(id);
		if (!machine) throw new Error(`unknown pipe end ${id}`);
		return portOf(machine.rig, machine.origin, h => h.kind === kind && (h.label ?? "").split(" · ")[0] === fluid);
	};
	const lanes = Math.max(3, ...tanks.map(t => (t.z ?? 3) + 1));
	for (const [i, pipe] of pipes.entries()) {
		const item = pipe.tier === "item";
		kit.line(
			pipe.tier,
			lane(end(pipe.from, item ? "itemOut" : "fluidOut", pipe.fluid), end(pipe.to, item ? "itemIn" : "fluidIn", pipe.fluid), lanes + i, i % 2),
			`pipe:${i}`,
			{
				name: `${pipe.fluid} · ${CONDUITS[pipe.tier].name}`,
				detail: pipe.detail
			}
		);
	}
	return kit.scene(...scenes);
}

function pick(rigs: DeviceRig[], suffix: string): DeviceRig {
	const rig = rigs.find(r => r.device.endsWith(suffix));
	if (!rig) throw new Error(`missing device ${suffix}`);
	return rig;
}

/** Step 3: the self-supplied sodium persulfate loop with hydrogen piped directly to fluid recovery. */
export function reagentScene(rigs: DeviceRig[]): Scene {
	const e1 = pick(rigs, "工业电解机-1号");
	const r1 = pick(rigs, "大型化学反应釜-1号");
	const r2 = pick(rigs, "大型化学反应釜-2号");
	const e2 = pick(rigs, "工业电解机-2号");
	const bath = pick(rigs, "工业化学浸洗机-1号");
	const tank = "流体回收（氢）";
	return rowScene(
		[e1, r1, r2, e2, bath],
		[
			{ from: e1.device, to: r1.device, fluid: "氧", tier: "crystal", detail: "27,000 L/批，100% 内部自供" },
			{ from: r1.device, to: r2.device, fluid: "硫酸", tier: "crystal", detail: "9,000 L/批" },
			{ from: r2.device, to: r1.device, fluid: "水", tier: "ender", detail: "首充 36,000 L + 中和回水闭环，不接外部水管" },
			{ from: e2.device, to: bath.device, fluid: "过硫酸钠", tier: "ender", detail: "每份粉碎矿 100 L" },
			{ from: e1.device, to: tank, fluid: "氢", tier: "crystal", detail: "2,000 L/批，直排流体回收（氢）" },
			{ from: e2.device, to: tank, fluid: "氢", tier: "crystal", detail: "2,000 L/批，直排流体回收（氢）" },
			{ from: r2.device, to: e2.device, fluid: "硫酸氢钠粉", tier: "item", detail: "直送电解机，不占频道" }
		],
		[{ id: tank, name: tank, detail: "两台电解机副产氢全部直排流体回收（氢）", x: 16, z: 4 }]
	);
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
	kit.part("storage", [0, 0, 2], "back", "inbus", WRITE_BUS(`进料 · 复用${stage}矿典过滤卡，优先级 0`));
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
	kit.part("storage", [8, 0, 0], "front", "outbus", WRITE_BUS(`回送 · 优先级 +10，精确选满 ${subnet.outgoing.length} 种`));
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
		kit.part("emitter", [6, 1, 0], "front", "emitter", {
			name: "ME标准发信器",
			detail: `${displayName(subnet.gate.item)} ≥ ${formatCount(subnet.gate.threshold)} 份时输出红石`,
			icon: "i_emitter"
		});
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
				[6, 1.32, 0],
				[6, 2, 0],
				[10, 2, 0],
				[10, 1, 0]
			],
			"gate",
			{ detail: `去${displayName(subnet.gate.target ?? subnet.gate.device ?? "门控设备")}的机器控制覆盖板` }
		);
	}
	kit.fiber([-1, 0, 3], "back", "dense", "fiber", FIBER);
	kit.line(
		"sub",
		[
			[0, 0, 0],
			[-1, 0, 0],
			[-1, 0, 2]
		],
		"sub"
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

/** Step 5: HF priority buffer with 32,000 L level gate on the feed line to Electrolysis 2 (never the controller). */
export function bufferScene(): Scene {
	const kit = new Kit();
	const tower = (x: number, height: number, part: string, name: string, detail: string) => {
		for (let y = 0; y < height; y++) kit.box([x, y, 0], "o_stank", part, { name, detail });
	};
	const cover = (block: Vec3, part: string, detail: string) =>
		kit.cover(block, "front", "o_fluiddetector", part, { name: "流体探测覆盖板", detail, icon: "o_fluiddetector" });
	tower(0, 3, "hf", "HF 缓冲罐", "≥ 64,000 L，只收氟碳-大化反-1号的氢氟酸（首充氟硅酸钠后自产闭环，无需外部 HF 管）");
	cover([0, 2, 0], "hfcover", "正向，阈值 32,000 L，仅门控送电解-2号的供液管/泵（严禁门控控制器）");
	kit.line(
		"ender",
		[
			[-1, 1, 0],
			[-3, 1, 0]
		],
		"hfin",
		{ name: "氢氟酸 · 来自氟碳-大化反-1号", detail: "4,000 L/批" }
	);
	kit.line(
		"ender",
		[
			[0, 0, 1],
			[0, 0, 4]
		],
		"hf1",
		{ name: "氢氟酸 · 优先级 1", detail: "无条件优先回流氟碳-大化反-1号（氟化钐精矿 2,000 L、合成氟硅酸 6,000 L）" }
	);
	kit.line(
		"ender",
		[
			[1, 1, 0],
			[3, 1, 0],
			[3, 0, 0],
			[3, 0, 4]
		],
		"hf2",
		{ name: "氢氟酸 · 优先级 2", detail: "跨线送电解-2号（ULV 8k / LV 16k 进仓），余量 ≥ 32,000 L 才放行" }
	);
	kit.box([3, 0, 5], "o_fluid_in", "e2", {
		name: "电解-2号 · HF 供液泵/进仓",
		detail: "仅门控供液导管或泵（有红石信号才放行），严禁门控电解-2号控制器"
	});
	kit.line(
		"redstone",
		[
			[0, 2, 1],
			[0, 2, 3],
			[3, 2, 3],
			[3, 2, 5],
			[3, 1, 5]
		],
		"hfgate",
		{ detail: "氢氟酸余量 ≥ 32,000 L 时打开送电解-2号的供液管/泵（不控电解机本体）" }
	);
	return kit.scene();
}

/** Step 6: Indium subnet (2 locked crates feeding LCR-1 GT 2718, 6 ch, no controller). */
export function crateScene(): Scene {
	const kit = new Kit();
	const indiumItems = ["洗净的方铅矿矿石", "洗净的闪锌矿矿石"];
	kit.line(
		"main",
		[
			[-4, 0, 2],
			[-4, 0, 5],
			[-2, 0, 5]
		],
		"main",
		{ detail: "主网线缆，与特殊处理子网分开走线" }
	);
	// Indium extraction subnet (6 ch, no controller).
	kit.part("storage", [-4, 0, 2], "right", "indiumInbus", WRITE_BUS("特殊处理矿典过滤卡，优先级 0（收方铅矿与闪锌矿）"));
	kit.block([-3, 0, 2], "meInterface", "indiumPort", BLANK_PORT("特殊处理子网入口，配置槽留空"));
	kit.line(
		"sub",
		[
			[-2, 0, 2],
			[5, 0, 2],
			[5, 0, 1]
		],
		"indiumSub",
		{ name: "特殊处理子网线缆", detail: "免控制器，共 6 频道（1 接口 + 2 双向总线 + 2 发信器 + 1 子网 GT 2718）" }
	);
	for (const [i, item] of indiumItems.entries()) {
		const x = i * 3;
		kit.box([x, 0, 0], "o_schest", `crate${i}`, { name: `${i + 1} 号箱 · 锁定超级箱`, detail: `${item}（独立防堵）` });
		kit.line(
			"sub",
			[
				[x, 0, 2],
				[x, 0, 1]
			],
			"indiumSub"
		);
		kit.part("storage", [x, 0, 1], "back", `bus${i}`, { name: "ME存储总线 · 双向", detail: `单物品白名单：${item}`, icon: "i_storage_bus" });
		kit.line(
			"sub",
			[
				[x + 1, 0, 2],
				[x + 1, 1, 2]
			],
			"indiumSub"
		);
		kit.part("emitter", [x + 1, 1, 2], "front", `emitter${i}`, {
			name: "ME标准发信器",
			detail: `${item}达到 80% 时报警（严禁回灌主网）`,
			icon: "i_emitter"
		});
	}
	kit.box([5, 0, 0], "o_me_in", "r1bus", { name: "大化反 1 号 · 子网 GT 2718", detail: "同时选洗净的方铅矿矿石 ×27、洗净的闪锌矿矿石 ×9" }, "chem");
	kit.fiber([-2, 0, 5], "back", "main", "indiumFiber", FIBER);
	kit.line(
		"sub",
		[
			[-2, 0, 2],
			[-2, 0, 4]
		],
		"indiumSub"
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
	[STOCK_STAGE]: [
		["o_qchest", "石头粉"],
		["o_schest", "试剂抽屉"]
	],
	垃圾桶: [["o_schest", "垃圾桶"]],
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
