#!/usr/bin/env node
/**
 * GTNH 2.9.0 LuV-AE Ore-Processing Route Recompute & CI Verification Engine.
 *
 * Modes:
 *   --export-snapshot [--names <path>] [--recipes <path>]
 *       Export a deterministic, trimmed GTNH 2.9.0 OreDict + recipe snapshot to
 *       scripts/data/luv-ae-gtnh-2.9.0.json.gz.
 *   --check
 *       Recompute routes, item transitions, stats, edges, bulk groups, routes.csv,
 *       transport.csv (#ore/ bulk rows), filters.txt, and graphs.json (home bulk counts)
 *       from scratch using the snapshot and stage OreDict rules; exit 1 on any drift.
 *   --recompute
 *       Recompute all derived artifacts from scratch and write back changed files.
 */
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const DATA_DIR = path.join(ROOT_DIR, "public/works/luv-ae");
const SNAPSHOT_PATH = path.join(SCRIPT_DIR, "data/luv-ae-gtnh-2.9.0.json.gz");

const TOPOLOGY_PATH = path.join(DATA_DIR, "topology.json");
const ROUTES_CSV_PATH = path.join(DATA_DIR, "routes.csv");
const TRANSPORT_CSV_PATH = path.join(DATA_DIR, "transport.csv");
const FILTERS_TXT_PATH = path.join(DATA_DIR, "filters.txt");
const GRAPHS_JSON_PATH = path.join(DATA_DIR, "graphs.json");

const DEFAULT_NAMES_PATH = path.resolve(ROOT_DIR, "../output/luv-ae/names.json");
const DEFAULT_RECIPES_PATH = path.resolve(ROOT_DIR, "../output/luv-ae/recipes.jsonl");

const SNAPSHOT_VERSION = "GTNH 2.9.0 / GT5U 5.09.54.265 / AE2 rv3-beta-1095-GTNH";
const AE2_MAX_RULE_LENGTH = 1024;
const MAX_SNAPSHOT_EUT = 131072;
const LUV_MAX_EUT = 32768;

const KEEP_MACHINES = new Set([
	"macerator",
	"orewasher",
	"chemicalbath",
	"digester",
	"sifter",
	"thermalcentrifuge",
	"multicentrifuge",
	"multidehydrator",
	"fluidextractor",
	"multielectro"
]);

const ORE_TAG_PREFIX = /^(?:ore|rawOre|crushed|dust|gem|nugget|quicksilver|coal|materialAspectShard|sand)/;
const ORE_FORM_TAG = /^(?:ore|crushed(?:Purified|Centrifuged)?|dust(?:Pure|Impure))[A-Z]/;

const EXTRA_ZH_IDS = ["HardcoreEnderExpansion:end_powder:0", "HardcoreEnderExpansion:igneous_rock:0", "HardcoreEnderExpansion:stardust:0"];

/** Exact GTNH 2.9.0 zh_CN localized names for newly referenced items whose raw dump lacks full zh_CN translation. */
const ZH_NAME_OVERRIDES = {
	"bartworks:gt.bwMetaGenerateddust:10098": "氯化锂粉",
	"fluid:fluorine": "氟",
	"fluid:hydrochloricacid_gt5u": "氢氯酸",
	"fluid:liquid_sodium": "液钠",
	"fluid:mercury": "汞",
	"fluid:molten.bromine": "熔融溴",
	"gregtech:gt.metaitem.01:1509": "小堆紫水晶粉",
	"miscutils:itemDustSelenium:0": "硒粉",
	"miscutils:itemDustStrontiumOxide:0": "氧化锶粉"
};

/**
 * Mapping from ordinary processing stage name to GT5U machine recipe selection parameters.
 * `batch: null` accepts the unique solid-only batch size (preferring 1 when multiple exist).
 * `fluids` lists all allowed single-fluid inputs when a stage hosts multiple chemical-bath fluids.
 */
const STAGE_MACHINE = {
	初段粉碎: { machine: "macerator", fluid: null, batch: 1 },
	蒸馏水洗: { machine: "orewasher", fluid: "fluid:ic2distilledwater", batch: 1 },
	过硫酸钠浸洗: { machine: "chemicalbath", fluid: "fluid:sodiumpersulfate", batch: 1 },
	酸氢浸洗: {
		machine: "chemicalbath",
		fluids: ["fluid:hydrogen", "fluid:hydrochloricacid_gt5u", "fluid:hydrofluoricacid_gt5u"],
		batch: 1
	},
	独居石处理: { machine: "digester", fluid: "fluid:nitricacid", batch: 2 },
	氟碳镧铈矿处理: { machine: "digester", fluid: "fluid:nitricacid", batch: 2 },
	油砂处理: { machine: "multicentrifuge", fluid: null, batch: 1 },
	气冰提取: { machine: "fluidextractor", fluid: null, batch: 1 },
	热力离心: { machine: "thermalcentrifuge", fluid: null, batch: 1 },
	筛矿: { machine: "sifter", fluid: null, batch: 1 },
	末段粉碎: { machine: "macerator", fluid: null, batch: 1 },
	副粉离心: { machine: "multicentrifuge", fluid: null, batch: null },
	电解: { machine: "multielectro", fluid: null, batch: null },
	脱水: { machine: "multidehydrator", fluid: null, batch: null }
};

/** Stages whose downstream transfers are authored exclusively in transport.edges rather than transport.bulk. */
const SPECIAL_CHAIN_SOURCES = new Set(["独居石处理", "氟碳镧铈矿处理"]);

/** Preferred canonical order for Monazite byproduct fluid recovery list. */
const MONO_FLUID_ORDER = ["一氧化碳", "蒸汽", "氧", "氢", "氯"];

/* ------------------------------------------------------------------ */
/* Generic helpers                                                    */
/* ------------------------------------------------------------------ */

function deepEqual(a, b) {
	if (a === b) return true;
	if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	if (Array.isArray(a)) {
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i += 1) {
			if (!deepEqual(a[i], b[i])) return false;
		}
		return true;
	}
	const keysA = Object.keys(a);
	const keysB = Object.keys(b);
	if (keysA.length !== keysB.length) return false;
	for (const key of keysA) {
		if (!Object.hasOwn(b, key) || !deepEqual(a[key], b[key])) return false;
	}
	return true;
}

function sameSet(listA, listB) {
	if (listA.length !== listB.length) return false;
	const setA = new Set(listA);
	if (setA.size !== listB.length) return false;
	for (const item of listB) {
		if (!setA.has(item)) return false;
	}
	return true;
}

function uniqueOrdered(values) {
	const seen = new Set();
	const out = [];
	for (const v of values) {
		if (!seen.has(v)) {
			seen.add(v);
			out.push(v);
		}
	}
	return out;
}

function detectFileStyle(text) {
	const hasBom = text.startsWith("\uFEFF");
	const body = hasBom ? text.slice(1) : text;
	const eol = body.includes("\r\n") ? "\r\n" : "\n";
	const hasTrailingEol = body.endsWith(eol);
	return { hasBom, body, eol, hasTrailingEol };
}

function parseCsv(rawText) {
	const { hasBom, body, eol, hasTrailingEol } = detectFileStyle(rawText);
	const rows = [];
	let row = [];
	let cell = "";
	let inQuotes = false;

	for (let i = 0; i < body.length; i += 1) {
		const ch = body[i];
		if (inQuotes) {
			if (ch === '"') {
				if (body[i + 1] === '"') {
					cell += '"';
					i += 1;
				} else {
					inQuotes = false;
				}
			} else {
				cell += ch;
			}
		} else if (ch === '"') {
			inQuotes = true;
		} else if (ch === ",") {
			row.push(cell);
			cell = "";
		} else if (ch === "\r" || ch === "\n") {
			if (ch === "\r" && body[i + 1] === "\n") i += 1;
			row.push(cell);
			rows.push(row);
			row = [];
			cell = "";
		} else {
			cell += ch;
		}
	}
	if (cell.length > 0 || row.length > 0) {
		row.push(cell);
		rows.push(row);
	}
	return { rows, hasBom, eol, hasTrailingEol };
}

function formatCsvCell(value) {
	const text = String(value);
	if (/[",\r\n]/.test(text)) {
		return `"${text.replaceAll('"', '""')}"`;
	}
	return text;
}

function serializeCsv(rows, { hasBom, eol, hasTrailingEol }) {
	const lines = rows.map(row => row.map(formatCsvCell).join(","));
	return `${hasBom ? "\uFEFF" : ""}${lines.join(eol)}${hasTrailingEol ? eol : ""}`;
}

function displayEndpoint(stage) {
	return stage === "流体储罐" ? "流体回收" : stage;
}

function formatPath(nodes) {
	return nodes.map(displayEndpoint).join(" → ");
}

function getCircuitNumber(id) {
	if (!id.startsWith("gregtech:gt.integrated_circuit:")) return null;
	const num = Number(id.slice("gregtech:gt.integrated_circuit:".length));
	return Number.isFinite(num) ? num : null;
}

/* ------------------------------------------------------------------ */
/* Snapshot export & load                                             */
/* ------------------------------------------------------------------ */

function exportSnapshot(namesPath, recipesPath) {
	const namesRaw = JSON.parse(readFileSync(namesPath, "utf8"));
	const allIds = Object.keys(namesRaw).sort();
	const checkedIDs = allIds.length;

	const oreDicts = {};
	const zhNameIds = new Set(EXTRA_ZH_IDS);
	for (const id of allIds) {
		const entry = namesRaw[id];
		const tags = Array.isArray(entry?.[1]) ? entry[1] : [];
		if (tags.length > 0) {
			oreDicts[id] = tags;
			if (tags.some(t => ORE_TAG_PREFIX.test(t))) {
				zhNameIds.add(id);
			}
		}
	}

	const recipes = [];
	const recipeLines = readFileSync(recipesPath, "utf8").split(/\r?\n/);
	for (let i = 0; i < recipeLines.length; i += 1) {
		const rawLine = recipeLines[i].trim();
		if (!rawLine) continue;
		const [machineFull, eut, ticks, inputs, outputs] = JSON.parse(rawLine);
		const ms = machineFull.split(".").at(-1);
		if (!KEEP_MACHINES.has(ms)) continue;
		if (!(eut > 0 && eut <= MAX_SNAPSHOT_EUT)) continue;
		if (!Array.isArray(inputs) || inputs.length === 0) continue;

		const solids = inputs.filter(([id]) => !id.startsWith("fluid:") && getCircuitNumber(id) === null);
		const fluids = inputs.filter(([id]) => id.startsWith("fluid:"));
		if (solids.length !== 1 || fluids.length > 1) continue;

		const solidTags = oreDicts[solids[0][0]] ?? [];
		if (!solidTags.some(t => ORE_TAG_PREFIX.test(t))) continue;

		recipes.push([ms, eut, ticks, inputs, outputs, i + 1]);
		for (const [id] of inputs) {
			if (getCircuitNumber(id) === null) zhNameIds.add(id);
		}
		for (const [id] of outputs) zhNameIds.add(id);
	}

	const zhNames = {};
	for (const id of [...zhNameIds, ...Object.keys(ZH_NAME_OVERRIDES)].sort()) {
		if (Object.hasOwn(ZH_NAME_OVERRIDES, id)) {
			zhNames[id] = ZH_NAME_OVERRIDES[id];
		} else {
			const entry = namesRaw[id];
			if (entry?.[0]) zhNames[id] = entry[0];
		}
	}

	const payload = {
		version: SNAPSHOT_VERSION,
		checkedIDs,
		oreDicts,
		zhNames,
		recipes
	};
	const jsonBytes = Buffer.from(JSON.stringify(payload), "utf8");
	const gz = gzipSync(jsonBytes, { level: 9 });
	// Zero MTIME (bytes 4..7) and pin OS byte (byte 9 = Unix) for deterministic builds.
	gz[4] = 0;
	gz[5] = 0;
	gz[6] = 0;
	gz[7] = 0;
	gz[9] = 3;

	mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
	writeFileSync(SNAPSHOT_PATH, gz);

	const gzSize = gz.length.toLocaleString("en-US");
	const rawSize = jsonBytes.length.toLocaleString("en-US");
	console.log(
		[
			`Exported snapshot: ${path.relative(ROOT_DIR, SNAPSHOT_PATH)}`,
			`  checkedIDs: ${checkedIDs}`,
			`  oreDicts:   ${Object.keys(oreDicts).length}`,
			`  zhNames:    ${Object.keys(zhNames).length}`,
			`  recipes:    ${recipes.length}`,
			`  size:       ${gzSize} bytes (${rawSize} bytes uncompressed)`
		].join("\n")
	);
}

function loadSnapshot() {
	let raw;
	try {
		raw = readFileSync(SNAPSHOT_PATH);
	} catch {
		const rel = path.relative(ROOT_DIR, SNAPSHOT_PATH);
		throw new Error(`Snapshot not found at ${rel}. Run "node scripts/luv-ae-routes.mjs --export-snapshot" first.`);
	}
	return JSON.parse(gunzipSync(raw).toString("utf8"));
}

/* ------------------------------------------------------------------ */
/* Stage rule compilation & AE2 OreDict matching                      */
/* ------------------------------------------------------------------ */

function compileStageRules(stages) {
	const rules = [];
	const errors = [];

	for (const [stage, def] of Object.entries(stages)) {
		if (!def.rule) continue;
		if (def.rule.length > AE2_MAX_RULE_LENGTH) {
			errors.push(`Stage "${stage}" OreDict rule exceeds AE2 ${AE2_MAX_RULE_LENGTH}-char limit (${def.rule.length})`);
		}
		try {
			rules.push([stage, new RegExp(def.rule)]);
		} catch (err) {
			errors.push(`Stage "${stage}" OreDict rule is invalid RegExp: ${err.message}`);
		}
	}

	const whitelistIds = new Set();
	for (const sample of stages.成品归仓?.samples ?? []) {
		for (const match of sample.matchAll(/（([^（）]+)）/g)) {
			whitelistIds.add(match[1]);
		}
	}

	return { rules, whitelistIds, errors };
}

function matchAllOreDicts(snapshot, rules, whitelistIds) {
	const matches = {};
	for (const [stage] of rules) matches[stage] = 0;

	const idToStage = new Map();
	const overlaps = [];

	for (const [id, tags] of Object.entries(snapshot.oreDicts)) {
		const hit = [];
		for (const [stage, re] of rules) {
			if (tags.some(t => re.test(t))) hit.push(stage);
		}
		if (hit.length > 1) {
			overlaps.push(`${id} (${tags.join(", ")}) matched multiple stages: ${hit.join(", ")}`);
		} else if (hit.length === 1) {
			const stage = hit[0];
			matches[stage] += 1;
			idToStage.set(id, stage);
		}
	}

	for (const id of whitelistIds) {
		if (!idToStage.has(id)) {
			idToStage.set(id, "成品归仓");
		}
	}

	return { matches, idToStage, overlaps };
}

/* ------------------------------------------------------------------ */
/* Recipe lookup & item graph recomputation                           */
/* ------------------------------------------------------------------ */

function buildRecipeIndex(snapshot) {
	const byKey = new Map();
	for (const rec of snapshot.recipes) {
		const [ms, , , inputs] = rec;
		const solid = inputs.find(([id]) => !id.startsWith("fluid:") && getCircuitNumber(id) === null);
		if (!solid) continue;
		const key = `${solid[0]}\0${ms}`;
		let list = byKey.get(key);
		if (!list) {
			list = [];
			byKey.set(key, list);
		}
		list.push(rec);
	}
	return byKey;
}

function pickRecipe(id, stage, recipeIndex) {
	const spec = STAGE_MACHINE[stage];
	if (!spec) return null;
	const candidates = recipeIndex.get(`${id}\0${spec.machine}`);
	if (!candidates || candidates.length === 0) return null;

	const matched = [];
	for (const rec of candidates) {
		const [, eut, , inputs] = rec;
		const solids = inputs.filter(([itemId]) => !itemId.startsWith("fluid:") && getCircuitNumber(itemId) === null);
		const fluids = inputs.filter(([itemId]) => itemId.startsWith("fluid:"));
		const circuits = inputs.map(([itemId]) => getCircuitNumber(itemId)).filter(n => n !== null);
		if (solids.length !== 1 || solids[0][0] !== id) continue;
		if (spec.fluids) {
			if (fluids.length !== 1 || !spec.fluids.includes(fluids[0][0])) continue;
		} else if (spec.fluid) {
			if (fluids.length !== 1 || fluids[0][0] !== spec.fluid) continue;
		} else if (fluids.length !== 0) {
			continue;
		}
		if (spec.batch !== null && solids[0][1] !== spec.batch) continue;
		matched.push({ rec, eut, solidQty: solids[0][1], fluids, circuit: circuits[0] ?? null });
	}
	if (matched.length === 0) return null;

	// Prefer LuV-tier (<= 32,768 EU/t) recipes, then circuit-free (or lowest circuit), then batch=1.
	const luvCandidates = matched.filter(c => c.eut <= LUV_MAX_EUT);
	const tierPool = luvCandidates.length > 0 ? luvCandidates : matched;

	const noCircuit = tierPool.filter(c => c.circuit === null);
	let pool;
	if (noCircuit.length > 0) {
		pool = noCircuit;
	} else {
		const minCircuit = Math.min(...tierPool.map(c => c.circuit));
		pool = tierPool.filter(c => c.circuit === minCircuit);
	}

	if (spec.batch === null) {
		const batchOne = pool.find(c => c.solidQty === 1);
		if (batchOne) return batchOne;
	}
	return pool[0];
}

function buildItemObject(existing, fields) {
	const obj = {};
	const keyOrder = existing && Object.keys(existing)[0] === "id" ? ["id", "name", "tag"] : ["name", "tag", "id"];
	for (const k of keyOrder) obj[k] = fields[k];
	obj.to = fields.to;
	obj.batch = fields.batch;
	obj.inputs = fields.inputs;
	obj.outputs = fields.outputs;
	if (fields.note !== undefined) obj.note = fields.note;
	if (fields.continuation !== undefined) obj.continuation = fields.continuation;
	return obj;
}

function recomputeItems(topology, snapshot, idToStage, recipeIndex) {
	const existingItems = topology.routes.items;
	const items = [];
	const idToIdx = new Map();
	const existingById = new Map();

	for (const [idx, item] of existingItems.entries()) {
		idToIdx.set(item.id, idx);
		existingById.set(item.id, item);
		items.push(item);
	}

	// Special-line intermediate dusts routed via OreDict cards inside mono:/bast: chains are tracked in transport.edges.
	const specialIntermediateIds = new Set();
	for (const e of topology.transport.edges) {
		const isSpecialDst = e.dst.startsWith("mono:") || e.dst.startsWith("bast:");
		if (!e.fluid && isSpecialDst && e.target !== "电解" && e.via === "主网分拣" && e.id) {
			specialIntermediateIds.add(e.id);
		}
	}

	// Derive 特殊处理 batch sizes (e.g. Galena 27, Sphalerite 9) directly from transport.edges / indium steps.
	const specialBatchById = new Map();
	for (const step of topology.indium?.steps ?? []) {
		for (const inp of step.inputs ?? []) {
			if (inp.id && !inp.id.startsWith("fluid:") && inp.qty > 0) {
				specialBatchById.set(inp.id, inp.qty);
			}
		}
	}

	const knownZhNameById = new Map();
	for (const key of ["mono", "bast", "ps", "indium"]) {
		for (const step of topology[key]?.steps ?? []) {
			for (const io of [...(step.inputs ?? []), ...(step.outputs ?? [])]) {
				if (io.id && io.name && !knownZhNameById.has(io.id)) {
					knownZhNameById.set(io.id, io.name);
				}
			}
		}
	}
	for (const edge of [...(topology.transport?.edges ?? []), ...(topology.transport?.feeds ?? []), ...(topology.transport?.pipes ?? [])]) {
		if (edge.id && edge.name && !knownZhNameById.has(edge.id)) {
			knownZhNameById.set(edge.id, edge.name);
		}
	}
	for (const m of topology.supply?.materials ?? []) {
		if (m.id && m.name && !knownZhNameById.has(m.id)) {
			knownZhNameById.set(m.id, m.name);
		}
	}

	const ensureItem = id => {
		const existingIdx = idToIdx.get(id);
		if (existingIdx !== undefined) return existingIdx;

		const isFluid = id.startsWith("fluid:");
		const tags = snapshot.oreDicts[id] ?? [];
		const matchedStage = idToStage.get(id) ?? "异常检查";
		const to = isFluid ? "流体储罐" : matchedStage;
		const firstTag = tags[0] ?? "";
		const specialBatch = specialBatchById.get(id) ?? 1;
		const entry = {
			name: ZH_NAME_OVERRIDES[id] ?? knownZhNameById.get(id) ?? snapshot.zhNames[id] ?? id,
			tag: isFluid ? "" : firstTag,
			id,
			to,
			batch: to === "特殊处理" ? specialBatch : 1,
			inputs: [],
			outputs: []
		};
		const newIdx = items.length;
		items.push(entry);
		idToIdx.set(id, newIdx);
		return newIdx;
	};

	// Discover any newly matched processing/storage items (excluding 成品归仓/垃圾桶 bulk sinks & 13 mono/bast intermediates).
	const discoveredIds = [];
	for (const [id, stage] of idToStage.entries()) {
		if (stage === "成品归仓" || stage === "垃圾桶" || specialIntermediateIds.has(id)) continue;
		if (!idToIdx.has(id)) discoveredIds.push(id);
	}
	discoveredIds.sort();
	for (const id of discoveredIds) ensureItem(id);

	const errors = [];
	const itemDiffs = [];

	// Fixed-point loop: newly discovered recipe outputs may themselves be processing items.
	for (let idx = 0; idx < items.length; idx += 1) {
		const current = items[idx];
		const existing = existingById.get(current.id);
		const isFluid = current.id.startsWith("fluid:");

		const fluidTo = existing?.to ?? "流体储罐";
		const solidTo = idToStage.get(current.id) ?? "异常检查";
		const to = isFluid ? fluidTo : solidTo;
		let batch = 1;
		if (to === "特殊处理") {
			batch = specialBatchById.get(current.id) ?? existing?.batch ?? 1;
		}
		let inputs = [];
		let outputs = [];

		if (!isFluid && STAGE_MACHINE[to]) {
			const picked = pickRecipe(current.id, to, recipeIndex);
			if (!picked) {
				errors.push(`Missing ${STAGE_MACHINE[to].machine} recipe for ${current.id} (${current.name}) in stage "${to}"`);
			} else {
				batch = picked.solidQty;
				inputs = picked.fluids.map(([fid, n, chance]) => ({ item: ensureItem(fid), n, chance }));
				outputs = picked.rec[4].map(([outId, n, chance]) => {
					const outIdx = ensureItem(outId);
					const outItem = items[outIdx];
					const entry = { item: outIdx, n, chance };
					if (outId.startsWith("fluid:")) {
						if (outItem.continuation) {
							entry.continuation = outItem.continuation;
						} else {
							entry.tank = outItem.name;
						}
					}
					return entry;
				});
			}
		}

		const nextFields = {
			name: existing ? existing.name : current.name,
			tag: existing ? existing.tag : current.tag,
			id: current.id,
			to,
			batch,
			inputs,
			outputs
		};
		if (existing?.note !== undefined && existing.to === to) {
			nextFields.note = existing.note;
		}
		if (existing?.continuation !== undefined) {
			nextFields.continuation = existing.continuation;
		}

		const rebuilt = buildItemObject(existing, nextFields);
		if (existing && deepEqual(existing, rebuilt)) {
			items[idx] = existing;
		} else {
			items[idx] = rebuilt;
			if (!existing) {
				itemDiffs.push(`+ items[${idx}] ${rebuilt.id} (${rebuilt.name}) -> ${rebuilt.to}`);
			} else {
				const parts = [
					`to=${existing.to}->${rebuilt.to}`,
					`batch=${existing.batch}->${rebuilt.batch}`,
					`outputs=${existing.outputs.length}->${rebuilt.outputs.length}`
				];
				itemDiffs.push(`~ items[${idx}] ${rebuilt.id} (${rebuilt.name}): ${parts.join(", ")}`);
			}
		}
	}

	return { items, itemDiffs, errors };
}

/* ------------------------------------------------------------------ */
/* Raw ore DFS path recomputation                                     */
/* ------------------------------------------------------------------ */

function deriveSpecialProcessingExits(topology) {
	// Derive exits from 特殊处理 using transport.edges (e.g., 特殊处理 -> 电解 -> 成品归仓/流体储罐, 特殊处理 -> 成品归仓).
	const exits = [];
	const seen = new Set();
	const pushExit = seq => {
		const key = seq.join("\0");
		if (!seen.has(key)) {
			seen.add(key);
			exits.push(seq);
		}
	};

	const indiumEdges = topology.transport.edges.filter(e => e.src.startsWith("indium:"));
	const goesToElectro = indiumEdges.some(e => e.source === "特殊处理" && e.target === "电解");
	const electroSolid = indiumEdges.some(e => e.source === "电解" && !e.fluid && e.target === "成品归仓");
	const directSolid = indiumEdges.some(e => e.source === "特殊处理" && !e.fluid && e.target === "成品归仓");
	const electroFluid = indiumEdges.some(e => e.source === "电解" && e.fluid && e.target === "流体回收");

	if (goesToElectro && electroSolid) pushExit(["电解", "分拣主网", "成品归仓"]);
	if (directSolid) pushExit(["分拣主网", "成品归仓"]);
	if (goesToElectro && electroFluid) pushExit(["电解", "流体储罐"]);

	if (exits.length === 0) pushExit([]);
	return exits;
}

function traceRawOrePaths(rawItemIdx, items, specialExits) {
	const paths = [];
	const seenPathKeys = new Set();
	const deferredFluidRecovery = [];

	const addPath = seq => {
		const key = seq.join("\0");
		if (!seenPathKeys.has(key)) {
			seenPathKeys.add(key);
			paths.push(seq);
		}
	};

	const dfs = (itemIdx, trail, visitedItems) => {
		const item = items[itemIdx];
		if (!item || item.outputs.length === 0) {
			if (item?.to === "特殊处理") {
				for (const suffix of specialExits) {
					addPath([...trail, ...suffix]);
				}
			} else {
				addPath(trail);
			}
			return;
		}

		// Stable 3-tier order: non-terminal solid outputs first (e.g. Neodymium's Monazite dust -> 电解),
		// then 100%-chance terminals (e.g. Oilsands Heavy Oil before 40% Sand), then <100% terminals.
		const outputRank = out => {
			const nextItem = items[out.item];
			if (!nextItem) return 3;
			const isNonTerminalSolid = !nextItem.id.startsWith("fluid:") && (nextItem.outputs.length > 0 || nextItem.to === "特殊处理");
			if (isNonTerminalSolid) return 0;
			return out.chance === 10000 ? 1 : 2;
		};
		const orderedOutputs = [...item.outputs].sort((a, b) => outputRank(a) - outputRank(b));

		for (const out of orderedOutputs) {
			const nextIdx = out.item;
			const nextItem = items[nextIdx];
			if (!nextItem) continue;

			if (out.continuation) {
				deferredFluidRecovery.push([...trail, "副产流体回收"]);
				continue;
			}
			if (nextItem.id.startsWith("fluid:")) {
				addPath([...trail, nextItem.to]);
				continue;
			}
			if (visitedItems.has(nextIdx)) {
				addPath([...trail, "分拣主网", nextItem.to]);
				continue;
			}

			const nextTrail = [...trail, "分拣主网", nextItem.to];
			if (nextItem.to === "特殊处理" && nextItem.outputs.length === 0) {
				for (const suffix of specialExits) {
					addPath([...nextTrail, ...suffix]);
				}
			} else if (nextItem.outputs.length === 0) {
				addPath(nextTrail);
			} else {
				const nextVisited = new Set(visitedItems);
				nextVisited.add(nextIdx);
				dfs(nextIdx, nextTrail, nextVisited);
			}
		}
	};

	const rawItem = items[rawItemIdx];
	dfs(rawItemIdx, ["分拣主网", rawItem.to], new Set([rawItemIdx]));
	for (const seq of deferredFluidRecovery) addPath(seq);

	return { path: paths[0] ?? ["分拣主网", rawItem.to], paths };
}

function recomputeRawRoutes(topology, items) {
	const specialExits = deriveSpecialProcessingExits(topology);
	const existingById = new Map(topology.routes.raw.map(r => [r.id, r]));

	const rawIndices = [];
	for (const [idx, item] of items.entries()) {
		if (item.tag.startsWith("rawOre") || existingById.has(item.id)) {
			rawIndices.push(idx);
		}
	}

	const existingOrder = topology.routes.raw.map(r => r.id);
	const rawIds = rawIndices.map(idx => items[idx].id);
	let orderedIndices;
	if (sameSet(existingOrder, rawIds)) {
		const idxById = new Map(rawIndices.map(idx => [items[idx].id, idx]));
		orderedIndices = existingOrder.map(id => idxById.get(id));
	} else {
		orderedIndices = [...rawIndices].sort((a, b) => {
			const tagA = items[a].tag.toLowerCase();
			const tagB = items[b].tag.toLowerCase();
			if (tagA !== tagB) return tagA < tagB ? -1 : 1;
			return items[a].id < items[b].id ? -1 : 1;
		});
	}

	const raw = [];
	const rawDiffs = [];

	for (const itemIdx of orderedIndices) {
		const item = items[itemIdx];
		const existing = existingById.get(item.id);
		const { path: mainPath, paths } = traceRawOrePaths(itemIdx, items, specialExits);

		const entry = {
			name: existing ? existing.name : item.name,
			tag: item.tag,
			id: item.id,
			item: itemIdx,
			path: mainPath,
			paths
		};
		if (existing?.note !== undefined) {
			entry.note = existing.note;
		}

		if (existing && deepEqual(existing, entry)) {
			raw.push(existing);
		} else {
			raw.push(entry);
			if (!existing) {
				rawDiffs.push(`+ routes.raw ${entry.tag} (${entry.name}): ${formatPath(entry.path)}`);
			} else {
				const prevPath = formatPath(existing.path);
				const nextPath = formatPath(entry.path);
				rawDiffs.push(`~ routes.raw ${entry.tag} (${entry.name}): ${prevPath} -> ${nextPath}`);
			}
		}
	}

	return { raw, rawDiffs };
}

/* ------------------------------------------------------------------ */
/* Lookup, bulk groups, edges, stats                                  */
/* ------------------------------------------------------------------ */

function recomputeLookup(topology, items, raw) {
	const rawIdxSet = new Set(raw.map(r => r.item));
	const desired = [];
	for (const [idx, item] of items.entries()) {
		if (rawIdxSet.has(idx)) continue;
		const isProcessOrInspect = item.to !== "成品归仓" && item.to !== "流体储罐";
		if (isProcessOrInspect || ORE_FORM_TAG.test(item.tag ?? "")) {
			desired.push(idx);
		}
	}

	const existing = topology.routes.lookup;
	if (sameSet(existing, desired)) {
		return { lookup: existing, changed: false };
	}

	const desiredSet = new Set(desired);
	const existingSet = new Set(existing);
	const kept = existing.filter(idx => desiredSet.has(idx));
	const added = desired.filter(idx => !existingSet.has(idx));
	added.sort((a, b) => {
		const keyA = `${items[a].tag || "\uffff"}\0${items[a].id}`;
		const keyB = `${items[b].tag || "\uffff"}\0${items[b].id}`;
		if (keyA !== keyB) return keyA < keyB ? -1 : 1;
		return 0;
	});
	return { lookup: [...kept, ...added], changed: true };
}

function recomputeBulk(topology, items, raw) {
	const groups = new Map();
	const addToGroup = (source, target, via, itemIdx) => {
		const key = `${source}\0${target}\0${via}`;
		let set = groups.get(key);
		if (!set) {
			set = new Set();
			groups.set(key, set);
		}
		set.add(itemIdx);
	};

	for (const r of raw) {
		const target = items[r.item].to;
		const via = target === "异常检查" ? "源端留存" : "主网分拣";
		addToGroup("分拣主网", target, via, r.item);
	}

	// Collect solid input IDs already modeled as explicit steps hosted on 电解 (mono/bast/indium steps)
	// so ordinary/rare-earth-world bulk dusts electrolyzed on 电解-2号 still emit transport.bulk edges.
	const explicitElectroSourceIds = new Set();
	for (const key of ["mono", "bast", "indium"]) {
		for (const step of topology[key]?.steps ?? []) {
			const ref = `${key}:${step.line}`;
			if (topology.transport?.nodes?.[ref]?.host !== "电解") continue;
			for (const inp of step.inputs ?? []) {
				if (!inp.fluid && inp.id) explicitElectroSourceIds.add(inp.id);
			}
		}
	}

	for (const item of items) {
		if (item.outputs.length === 0) continue;
		if (SPECIAL_CHAIN_SOURCES.has(item.to)) continue;
		if (item.to === "电解" && explicitElectroSourceIds.has(item.id)) continue;
		for (const out of item.outputs) {
			const outItem = items[out.item];
			if (!outItem) continue;
			const isFluid = outItem.id.startsWith("fluid:");
			const target = isFluid ? "流体储罐" : outItem.to;
			const via = isFluid ? "独立管道" : "主网分拣";
			addToGroup(item.to, target, via, out.item);
		}
	}

	const existingBulk = topology.transport.bulk;
	const existingMap = new Map(existingBulk.map(g => [`${g.source}\0${g.target}\0${g.via}`, g]));
	const orderedKeys = [];
	const seenKeys = new Set();

	for (const g of existingBulk) {
		const key = `${g.source}\0${g.target}\0${g.via}`;
		if (groups.has(key)) {
			orderedKeys.push(key);
			seenKeys.add(key);
		}
	}
	for (const key of [...groups.keys()].sort()) {
		if (!seenKeys.has(key)) orderedKeys.push(key);
	}

	const bulk = [];
	const bulkDiffs = [];

	for (const key of orderedKeys) {
		const [source, target, via] = key.split("\0");
		const desiredItems = [...groups.get(key)];
		const existing = existingMap.get(key);

		let sortedItems;
		if (existing && sameSet(existing.items, desiredItems)) {
			sortedItems = existing.items;
		} else {
			sortedItems = desiredItems.sort((a, b) => items[a].name.localeCompare(items[b].name, "zh-CN") || a - b);
		}

		const nextGroup = { source, target, via, items: sortedItems };
		if (existing && deepEqual(existing, nextGroup)) {
			bulk.push(existing);
		} else {
			bulk.push(nextGroup);
			const groupLabel = `${source} -> ${target} (${via})`;
			if (!existing) {
				bulkDiffs.push(`+ transport.bulk ${groupLabel}: ${sortedItems.length} items`);
			} else {
				bulkDiffs.push(`~ transport.bulk ${groupLabel}: ${existing.items.length} -> ${sortedItems.length} items`);
			}
		}
	}

	for (const g of existingBulk) {
		const key = `${g.source}\0${g.target}\0${g.via}`;
		if (!groups.has(key)) {
			bulkDiffs.push(`- transport.bulk ${g.source} -> ${g.target} (${g.via}): removed (${g.items.length} items)`);
		}
	}

	return { bulk, bulkDiffs };
}

function computeRawEdgeCounts(raw) {
	const counts = new Map();
	const bump = (from, to, set) => {
		const key = `${from}\0${to}`;
		if (set.has(key)) return;
		set.add(key);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	};

	for (const r of raw) {
		const seenForOre = new Set();
		for (const p of r.paths) {
			const stations = p.filter(s => s !== "分拣主网");
			if (stations.length === 0) continue;
			bump("分拣主网", stations[0], seenForOre);
			for (let i = 0; i + 1 < stations.length; i += 1) {
				bump(stations[i], stations[i + 1], seenForOre);
			}
		}
	}
	return counts;
}

function sortWithPreferredOrder(names, preferred) {
	const rank = new Map(preferred.map((name, i) => [name, i]));
	return [...names].sort((a, b) => {
		const ra = rank.get(a);
		const rb = rank.get(b);
		if (ra !== undefined && rb !== undefined) return ra - rb;
		if (ra !== undefined) return -1;
		if (rb !== undefined) return 1;
		return a.localeCompare(b, "zh-CN");
	});
}

function pickExamples(existingExamples, validNames, preferredNames = validNames) {
	const limit = Math.min(3, validNames.length);
	if (!Array.isArray(existingExamples) || existingExamples.length === 0 || existingExamples.length < limit) {
		return preferredNames.slice(0, limit);
	}
	const validSet = new Set(validNames);
	if (existingExamples.length <= validNames.length && existingExamples.every(name => validSet.has(name))) {
		return existingExamples;
	}
	return preferredNames.slice(0, limit);
}

function recomputeEdges(topology, items, raw, bulk) {
	const rawEdgeCounts = computeRawEdgeCounts(raw);
	const existingEdges = topology.routes.edges;
	const existingByKey = new Map(existingEdges.map(e => [`${e.from}\0${e.to}`, e]));

	const trEdges = topology.transport.edges;
	const trNodes = topology.transport.nodes;
	const isReagentLoop = e => Boolean(trNodes[e.src]?.url?.includes("/药剂与回用/"));
	const collectEdgeNames = predicate => uniqueOrdered(trEdges.filter(predicate).map(e => e.name));

	const computedByKey = new Map();

	// 1. All bulk-derived edges.
	for (const g of bulk) {
		const key = `${g.source}\0${g.target}`;
		const existing = existingByKey.get(key);
		const names = uniqueOrdered(g.items.map(idx => items[idx].name));
		const nextEdge = {
			from: g.source,
			to: g.target,
			count: g.items.length,
			rawCount: rawEdgeCounts.get(key) ?? 0,
			examples: pickExamples(existing?.examples, names)
		};
		computedByKey.set(key, nextEdge);
	}

	// 2. Special-chain edges derived from transport.edges.
	const registerSpecialEdge = (from, to, names, opts = {}) => {
		const { includeProducts = false, includeRawCount = true, preferredOrder = null } = opts;
		const key = `${from}\0${to}`;
		const existing = existingByKey.get(key);
		let orderedProducts = names;
		if (existing?.products && sameSet(existing.products, names)) {
			orderedProducts = existing.products;
		} else if (preferredOrder) {
			orderedProducts = sortWithPreferredOrder(names, preferredOrder);
		}

		// When count/products grew (e.g. 独居石处理 -> 副产流体回收 3 -> 5), refresh examples to lead from canonical order.
		const countChanged = Boolean(existing && existing.count !== orderedProducts.length);
		let examples;
		if (countChanged && preferredOrder) {
			examples = orderedProducts.slice(0, Math.min(3, orderedProducts.length));
		} else {
			examples = pickExamples(existing?.examples, orderedProducts, orderedProducts);
		}

		const edge = {};
		if (existing && Object.keys(existing)[2] === "examples") {
			edge.from = from;
			edge.to = to;
			edge.examples = examples;
			edge.count = orderedProducts.length;
			if (includeRawCount) edge.rawCount = rawEdgeCounts.get(key) ?? 0;
			if (includeProducts) edge.products = orderedProducts;
		} else {
			edge.from = from;
			edge.to = to;
			edge.count = orderedProducts.length;
			if (includeRawCount) edge.rawCount = rawEdgeCounts.get(key) ?? 0;
			edge.examples = examples;
			if (includeProducts) edge.products = orderedProducts;
		}
		computedByKey.set(key, edge);
	};

	const monoSolids = collectEdgeNames(e => e.src.startsWith("mono:") && !e.fluid && e.target === "成品归仓" && !isReagentLoop(e));
	registerSpecialEdge("独居石处理", "成品归仓", monoSolids, { includeProducts: false });

	const monoFluids = collectEdgeNames(e => e.src.startsWith("mono:") && e.fluid && e.target === "流体回收");
	registerSpecialEdge("独居石处理", "副产流体回收", monoFluids, { includeProducts: true, preferredOrder: MONO_FLUID_ORDER });

	const bastSolids = collectEdgeNames(e => e.src.startsWith("bast:") && !e.fluid && e.target === "成品归仓" && !isReagentLoop(e));
	registerSpecialEdge("氟碳镧铈矿处理", "成品归仓", bastSolids, { includeProducts: true });

	const bastFluids = collectEdgeNames(e => e.src.startsWith("bast:") && e.fluid && e.target === "流体回收");
	registerSpecialEdge("氟碳镧铈矿处理", "副产流体回收", bastFluids, { includeProducts: true });

	const specialToElectro = collectEdgeNames(e => e.source === "特殊处理" && e.target === "电解");
	registerSpecialEdge("特殊处理", "电解", specialToElectro, { includeRawCount: false });

	const specialToStock = collectEdgeNames(e => e.source === "特殊处理" && !e.fluid && e.target === "成品归仓");
	registerSpecialEdge("特殊处理", "成品归仓", specialToStock, { includeRawCount: false });

	const electroSolids = collectEdgeNames(e => e.source === "电解" && !e.fluid && e.target === "成品归仓");
	registerSpecialEdge("电解", "成品归仓", electroSolids, { includeProducts: true });

	const electroFluids = collectEdgeNames(e => e.source === "电解" && e.fluid && e.target === "流体回收");
	registerSpecialEdge("电解", "流体储罐", electroFluids, { includeProducts: true });

	// Preserve existing edge ordering; append any newly introduced edges sorted deterministically.
	const orderedKeys = [];
	const seen = new Set();
	for (const e of existingEdges) {
		const key = `${e.from}\0${e.to}`;
		if (computedByKey.has(key)) {
			orderedKeys.push(key);
			seen.add(key);
		}
	}
	for (const key of [...computedByKey.keys()].sort()) {
		if (!seen.has(key)) orderedKeys.push(key);
	}

	const edges = [];
	const edgeDiffs = [];

	for (const key of orderedKeys) {
		const nextEdge = computedByKey.get(key);
		const existing = existingByKey.get(key);
		if (existing && deepEqual(existing, nextEdge)) {
			edges.push(existing);
		} else {
			edges.push(nextEdge);
			const edgeLabel = `${nextEdge.from} -> ${nextEdge.to}`;
			if (!existing) {
				edgeDiffs.push(`+ routes.edges ${edgeLabel}: count=${nextEdge.count}`);
			} else {
				const prodSuffix = nextEdge.products ? `, products=[${nextEdge.products.join("、")}]` : "";
				edgeDiffs.push(`~ routes.edges ${edgeLabel}: count ${existing.count} -> ${nextEdge.count}${prodSuffix}`);
			}
		}
	}

	for (const e of existingEdges) {
		const key = `${e.from}\0${e.to}`;
		if (!computedByKey.has(key)) {
			edgeDiffs.push(`- routes.edges ${e.from} -> ${e.to}: removed`);
		}
	}

	return { edges, edgeDiffs };
}

function recomputeStats(topology, snapshot, matches, items, raw, lookup) {
	const existing = topology.routes.stats;

	const firstCounts = new Map();
	let processable = 0;
	for (const r of raw) {
		const firstStage = items[r.item].to;
		firstCounts.set(firstStage, (firstCounts.get(firstStage) ?? 0) + 1);
		if (firstStage !== "异常检查" && firstStage !== "垃圾桶") processable += 1;
	}

	const first = {};
	for (const k of Object.keys(existing.first ?? {})) {
		if (firstCounts.has(k)) first[k] = firstCounts.get(k);
	}
	for (const k of [...firstCounts.keys()].sort()) {
		if (!Object.hasOwn(first, k)) first[k] = firstCounts.get(k);
	}

	const stationCounts = new Map();
	for (const r of raw) {
		const visited = new Set();
		for (const p of r.paths) {
			for (const s of p) {
				if (s !== "分拣主网") visited.add(s);
			}
		}
		for (const s of visited) {
			stationCounts.set(s, (stationCounts.get(s) ?? 0) + 1);
		}
	}
	const stationRaw = {};
	for (const k of [...stationCounts.keys()].sort()) {
		stationRaw[k] = stationCounts.get(k);
	}

	const recipes = items.filter(it => it.outputs.length > 0).length;

	const nextStats = {
		raw: raw.length,
		processable,
		mode: existing.mode,
		first,
		matches,
		recipes,
		lookup: lookup.length,
		checkedIDs: snapshot.checkedIDs,
		stationRaw
	};

	const statsDiffs = [];
	if (!deepEqual(existing, nextStats)) {
		for (const key of Object.keys(nextStats)) {
			if (!deepEqual(existing[key], nextStats[key])) {
				statsDiffs.push(`~ routes.stats.${key}: ${JSON.stringify(existing[key])} -> ${JSON.stringify(nextStats[key])}`);
			}
		}
	}

	return { stats: deepEqual(existing, nextStats) ? existing : nextStats, statsDiffs };
}

/* ------------------------------------------------------------------ */
/* Secondary artifacts: routes.csv, transport.csv, filters.txt, graphs */
/* ------------------------------------------------------------------ */

function buildRawSummary(rawEntry, topology) {
	const endpoint = displayEndpoint(rawEntry.path.at(-1));

	if (rawEntry.tag === "rawOreBastnasite" && rawEntry.path.includes("氟碳镧铈矿处理")) {
		const acetoneEdge = topology.transport.edges.find(e => e.src === "bast:41583" && e.name === "丙酮");
		const acetoneNote = acetoneEdge?.target === "流体回收" ? "稀释丙酮加热成丙酮直排流体回收" : "稀释丙酮加热回用";
		const tail = `主线末道每批投入氟碳镧铈罕土氧化物悬浊液 1,000 L，产出钕稀土精粉 ×1（80%）、钐稀土精粉 ×1（50%）、稀释丙酮 750 L（100%）。两种精矿分别进入元素分离，${acetoneNote}。详见 bastnasite.csv`;
		return `煮解与调理 → 定比溶解与过滤 → 氧化与分铈 → 分离两种精矿\n${tail}`;
	}
	if (rawEntry.tag === "rawOreMonazite" && rawEntry.path.includes("独居石处理")) {
		return "煮解与溶解 → 中和与分离 → 硝浸与磁选 → 提取钐和钆\n末道每批投入钐沉淀粉 ×3，产出钐粉 ×2、钆粉 ×1，送成品归仓。详见 monazite.csv";
	}
	if ((rawEntry.tag === "rawOreGalena" || rawEntry.tag === "rawOreSphalerite") && rawEntry.path.includes("特殊处理")) {
		return "洗净矿按 3∶1 合批提铟。置换产铟粉，铅锌溶液送电解，铅、银、锌、硫粉归仓，水单独回收。";
	}
	if (rawEntry.tag === "rawOreOilsands" && rawEntry.path.includes("油砂处理")) {
		return "流体回收（仅收粗油砂矿石 ^rawOreOilsands$，稳定产 2,000 L 重油 + 40% 沙子归仓；精准采集油砂矿块留异常检查）";
	}
	if (rawEntry.note) {
		return `${endpoint}。${rawEntry.note}`;
	}
	return endpoint;
}

function recomputeRoutesCsv(existingText, topology, raw) {
	const parsed = parseCsv(existingText);
	const header = parsed.rows[0] ?? ["原料", "矿典", "主路径", "所有可能路径（含概率副产）", "主线终点与摘要"];
	const existingByTag = new Map(parsed.rows.slice(1).map(row => [row[1], row]));

	const nextRows = [header];
	const diffs = [];

	for (const r of raw) {
		const nextRow = [r.name, r.tag, formatPath(r.path), r.paths.map(formatPath).join("\n"), buildRawSummary(r, topology)];
		nextRows.push(nextRow);
		const prev = existingByTag.get(r.tag);
		if (!prev) {
			diffs.push(`+ routes.csv ${r.tag} (${r.name})`);
		} else if (!deepEqual(prev, nextRow)) {
			const changedCols = [];
			for (let c = 0; c < nextRow.length; c += 1) {
				if (prev[c] !== nextRow[c]) changedCols.push(header[c] ?? `col${c}`);
			}
			diffs.push(`~ routes.csv ${r.tag} (${r.name}) [${changedCols.join(", ")}]`);
		}
	}

	const nextTags = new Set(raw.map(r => r.tag));
	for (const [tag, row] of existingByTag.entries()) {
		if (!nextTags.has(tag)) diffs.push(`- routes.csv ${tag} (${row[0]})`);
	}

	const nextText = serializeCsv(nextRows, parsed);
	return { nextText, changed: nextText !== existingText, diffs };
}

function recomputeTransportCsv(existingText, topology, items, bulk) {
	const parsed = parseCsv(existingText);
	const stages = topology.stages;

	const headerAndSpecialRows = [];
	const existingBulkByKey = new Map();
	const existingBulkRows = [];

	for (const [rowIdx, row] of parsed.rows.entries()) {
		const link = row[11] ?? "";
		if (rowIdx > 0 && link.startsWith("#ore/")) {
			existingBulkRows.push(row);
			const itemId = link.slice("#ore/".length);
			const source = row[0] === "统一投料" ? "分拣主网" : row[0];
			const target = row[6];
			const via = row[2];
			existingBulkByKey.set(`${source}\0${target}\0${via}\0${itemId}`, row);
		} else {
			headerAndSpecialRows.push(row);
		}
	}

	const nextBulkRows = [];
	for (const g of bulk) {
		for (const itemIdx of g.items) {
			const item = items[itemIdx];
			const key = `${g.source}\0${g.target}\0${g.via}\0${item.id}`;
			const prev = existingBulkByKey.get(key);

			const isHold = g.source === "分拣主网" && g.target === "异常检查";
			const srcStage = isHold ? "统一投料" : g.source;
			let srcEnd;
			if (g.source === "分拣主网") {
				srcEnd = isHold ? "投料缓冲箱" : "分拣主网";
			} else {
				srcEnd = `${g.source} · ${stages[g.source].network.machine}`;
			}
			const dstEnd = g.target === "流体储罐" ? "流体储罐" : `${g.target} · ${stages[g.target].network.machine}`;
			const isTerminal = g.target === "成品归仓" || g.target === "垃圾桶" || g.target === "异常检查" || g.target === "流体储罐";
			const demand = isTerminal ? "" : String(item.batch);
			const unit = g.via === "独立管道" ? "L" : "份";

			nextBulkRows.push([
				srcStage,
				srcEnd,
				g.via,
				item.name,
				prev?.[4] ?? "",
				prev?.[5] ?? "",
				g.target,
				dstEnd,
				demand,
				unit,
				prev?.[10] ?? "按矿种查单批配方",
				`#ore/${item.id}`
			]);
		}
	}

	const diffs = [];
	if (existingBulkRows.length !== nextBulkRows.length) {
		diffs.push(`~ transport.csv #ore/ bulk rows: ${existingBulkRows.length} -> ${nextBulkRows.length}`);
	} else {
		let changedCount = 0;
		for (let i = 0; i < nextBulkRows.length; i += 1) {
			if (!deepEqual(existingBulkRows[i], nextBulkRows[i])) {
				changedCount += 1;
				if (changedCount <= 10) {
					const row = nextBulkRows[i];
					diffs.push(`~ transport.csv bulk row ${i + 1}: ${row[0]} -> ${row[6]} (${row[3]})`);
				}
			}
		}
		if (changedCount > 10) {
			diffs.push(`~ transport.csv ... and ${changedCount - 10} more bulk row changes`);
		}
	}

	const nextText = serializeCsv([...headerAndSpecialRows, ...nextBulkRows], parsed);
	return { nextText, changed: nextText !== existingText, diffs };
}

function recomputeFiltersTxt(existingText, stages) {
	const { hasBom, body, eol, hasTrailingEol } = detectFileStyle(existingText);
	const lines = (hasTrailingEol ? body.slice(0, -eol.length) : body).split(eol);
	const expectedStages = Object.entries(stages).filter(([, def]) => Boolean(def.rule));
	const foundStages = new Set();
	const diffs = [];

	for (let i = 0; i < lines.length; i += 1) {
		const headerMatch = /^([^\s·]+) {2}· {2}(.+)$/.exec(lines[i]);
		if (!headerMatch) continue;
		const stage = headerMatch[1];
		const def = stages[stage];
		if (!def?.rule) continue;
		foundStages.add(stage);

		if (lines[i + 1] !== def.rule) {
			diffs.push(`~ filters.txt "${stage}" rule mismatch`);
			lines[i + 1] = def.rule;
		}
	}

	for (const [stage] of expectedStages) {
		if (!foundStages.has(stage)) {
			diffs.push(`! filters.txt missing stage header for "${stage}"`);
		}
	}

	const nextText = `${hasBom ? "\uFEFF" : ""}${lines.join(eol)}${hasTrailingEol ? eol : ""}`;
	return { nextText, changed: nextText !== existingText, diffs };
}

function recomputeGraphsJson(existingText, topology, items, bulk) {
	const graphs = JSON.parse(existingText);
	const bulkByPair = new Map();
	for (const g of bulk) {
		if (g.via === "独立管道") continue;
		bulkByPair.set(`${g.source}\0${g.target}`, g);
	}

	// Pairs that also carry explicit solid flows in transport.edges mix bulk + special-line items on one home detail line.
	const specialSolidPairs = new Set();
	for (const e of topology.transport.edges) {
		if (!e.fluid && e.via === "主网分拣") {
			specialSolidPairs.add(`${e.source}\0${e.target}`);
		}
	}

	const diffs = [];
	const homeEdges = graphs.home?.edges ?? [];

	for (const edge of homeEdges) {
		if (edge.kind !== "item" || typeof edge.detail !== "string") continue;
		const lines = edge.detail.split("\n");
		const loc = `${edge.src} -> ${edge.dst}`;
		let edgeChanged = false;

		for (let i = 0; i < lines.length; i += 1) {
			const line = lines[i];
			const match = /^([^\s→]+) → ([^\s\u3000]+)\u3000(.+)$/.exec(line);
			if (!match) continue;
			const [, rawSrc, dst, rest] = match;
			const src = rawSrc === "统一投料" ? "分拣主网" : rawSrc;
			const key = `${src}\0${dst}`;
			const bulkGroup = bulkByPair.get(key);
			if (!bulkGroup) continue;

			const countMatch = /^(\d+) 种(.*)$/.exec(rest);
			if (countMatch) {
				const prevCount = Number(countMatch[1]);
				const nextCount = bulkGroup.items.length;
				if (prevCount !== nextCount) {
					lines[i] = `${rawSrc} → ${dst}\u3000${nextCount} 种${countMatch[2]}`;
					edgeChanged = true;
					diffs.push(`~ graphs.json home [${loc}] ${rawSrc} → ${dst}: ${prevCount} 种 -> ${nextCount} 种`);
				}
			} else if (!specialSolidPairs.has(key) && bulkGroup.items.length <= 10 && !rest.includes("（主网回流")) {
				const expectedNames = bulkGroup.items.map(idx => items[idx].name);
				if (!sameSet(rest.split("、"), expectedNames)) {
					lines[i] = `${rawSrc} → ${dst}\u3000${expectedNames.join("、")}`;
					edgeChanged = true;
					diffs.push(`~ graphs.json home [${loc}] ${rawSrc} → ${dst}: item list drift`);
				}
			}
		}

		if (edgeChanged) {
			edge.detail = lines.join("\n");
		}
	}

	const trailing = existingText.endsWith("\n") ? "\n" : "";
	const nextText = diffs.length > 0 ? `${JSON.stringify(graphs)}${trailing}` : existingText;
	return { nextText, changed: diffs.length > 0, diffs };
}

/* ------------------------------------------------------------------ */
/* Full pipeline orchestrator                                         */
/* ------------------------------------------------------------------ */

function runPipeline() {
	const snapshot = loadSnapshot();

	const topologyText = readFileSync(TOPOLOGY_PATH, "utf8");
	const topology = JSON.parse(topologyText);
	const routesCsvText = readFileSync(ROUTES_CSV_PATH, "utf8");
	const transportCsvText = readFileSync(TRANSPORT_CSV_PATH, "utf8");
	const filtersTxtText = readFileSync(FILTERS_TXT_PATH, "utf8");
	const graphsJsonText = readFileSync(GRAPHS_JSON_PATH, "utf8");

	const { rules, whitelistIds, errors: ruleErrors } = compileStageRules(topology.stages);
	const { matches, idToStage, overlaps } = matchAllOreDicts(snapshot, rules, whitelistIds);
	const recipeIndex = buildRecipeIndex(snapshot);

	const { items, itemDiffs, errors: itemErrors } = recomputeItems(topology, snapshot, idToStage, recipeIndex);
	const { raw, rawDiffs } = recomputeRawRoutes(topology, items);
	const { lookup, changed: lookupChanged } = recomputeLookup(topology, items, raw);
	const { bulk, bulkDiffs } = recomputeBulk(topology, items, raw);
	const { edges, edgeDiffs } = recomputeEdges(topology, items, raw, bulk);
	const { stats, statsDiffs } = recomputeStats(topology, snapshot, matches, items, raw, lookup);

	const fatalErrors = [...ruleErrors, ...overlaps, ...itemErrors];
	const lookupDiffs = lookupChanged ? [`~ routes.lookup: ${topology.routes.lookup.length} -> ${lookup.length}`] : [];
	const topologyDiffs = [...itemDiffs, ...rawDiffs, ...lookupDiffs, ...bulkDiffs, ...edgeDiffs, ...statsDiffs];

	const nextTopology = {
		...topology,
		routes: {
			...topology.routes,
			stats,
			edges,
			raw,
			items,
			lookup
		},
		transport: {
			...topology.transport,
			bulk
		}
	};
	const topologyTrailing = topologyText.endsWith("\n") ? "\n" : "";
	const nextTopologyText = topologyDiffs.length > 0 ? `${JSON.stringify(nextTopology)}${topologyTrailing}` : topologyText;
	const topologyRes = { nextText: nextTopologyText, changed: nextTopologyText !== topologyText, diffs: topologyDiffs };

	const routesCsvRes = recomputeRoutesCsv(routesCsvText, nextTopology, raw);
	const transportCsvRes = recomputeTransportCsv(transportCsvText, nextTopology, items, bulk);
	const filtersTxtRes = recomputeFiltersTxt(filtersTxtText, nextTopology.stages);
	const graphsJsonRes = recomputeGraphsJson(graphsJsonText, nextTopology, items, bulk);

	const files = [
		{ path: TOPOLOGY_PATH, label: "public/works/luv-ae/topology.json", ...topologyRes },
		{ path: ROUTES_CSV_PATH, label: "public/works/luv-ae/routes.csv", ...routesCsvRes },
		{ path: TRANSPORT_CSV_PATH, label: "public/works/luv-ae/transport.csv", ...transportCsvRes },
		{ path: FILTERS_TXT_PATH, label: "public/works/luv-ae/filters.txt", ...filtersTxtRes },
		{ path: GRAPHS_JSON_PATH, label: "public/works/luv-ae/graphs.json", ...graphsJsonRes }
	];

	return { fatalErrors, files, stats, items, raw, bulk, edges };
}

function parseCliArgs(argv) {
	const args = { mode: null, namesPath: DEFAULT_NAMES_PATH, recipesPath: DEFAULT_RECIPES_PATH };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--export-snapshot" || arg === "--check" || arg === "--recompute") {
			if (args.mode && args.mode !== arg) {
				throw new Error(`Conflicting modes: ${args.mode} and ${arg}`);
			}
			args.mode = arg;
		} else if (arg === "--names") {
			args.namesPath = path.resolve(argv[i + 1] ?? "");
			i += 1;
		} else if (arg === "--recipes") {
			args.recipesPath = path.resolve(argv[i + 1] ?? "");
			i += 1;
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}
	if (!args.mode) {
		const modes = "--export-snapshot | --check | --recompute";
		throw new Error(`Usage: node scripts/luv-ae-routes.mjs <${modes}> [--names <path>] [--recipes <path>]`);
	}
	return args;
}

function main() {
	let cli;
	try {
		cli = parseCliArgs(process.argv.slice(2));
	} catch (err) {
		console.error(err.message);
		process.exit(2);
	}

	if (cli.mode === "--export-snapshot") {
		exportSnapshot(cli.namesPath, cli.recipesPath);
		return;
	}

	const { fatalErrors, files, stats, items, raw, bulk, edges } = runPipeline();

	if (fatalErrors.length > 0) {
		console.error(`Fatal validation errors (${fatalErrors.length}):`);
		for (const msg of fatalErrors.slice(0, 30)) console.error(`  - ${msg}`);
		if (fatalErrors.length > 30) console.error(`  ... and ${fatalErrors.length - 30} more`);
		process.exit(1);
	}

	const changedFiles = files.filter(f => f.changed || f.diffs.length > 0);

	if (cli.mode === "--check") {
		if (changedFiles.length > 0) {
			console.error(`LuV-AE route check FAILED (${changedFiles.length} file(s) out of sync):`);
			for (const file of changedFiles) {
				console.error(`\n[${file.label}] (${file.diffs.length} diff(s))`);
				for (const d of file.diffs.slice(0, 20)) console.error(`  ${d}`);
				if (file.diffs.length > 20) console.error(`  ... and ${file.diffs.length - 20} more`);
			}
			console.error('\nRun "pnpm routes:recompute" to regenerate derived ore-tracking artifacts.');
			process.exit(1);
		}
		const summaryParts = [
			`${stats.checkedIDs} IDs checked`,
			`${items.length} items (${stats.recipes} recipes)`,
			`${raw.length} raw ores (${stats.processable} processable)`,
			`${stats.lookup} lookup`,
			`${edges.length} route edges`,
			`${bulk.length} bulk groups`
		];
		console.log(`LuV-AE route check OK: ${summaryParts.join(", ")}.`);
		return;
	}

	// --recompute
	if (changedFiles.length === 0) {
		console.log("LuV-AE recompute: already up to date (0 files changed).");
		return;
	}
	for (const file of changedFiles) {
		if (file.changed) {
			writeFileSync(file.path, file.nextText, "utf8");
		}
		console.log(`Updated ${file.label} (${file.diffs.length} change(s)):`);
		for (const d of file.diffs.slice(0, 20)) console.log(`  ${d}`);
		if (file.diffs.length > 20) console.log(`  ... and ${file.diffs.length - 20} more`);
	}
}

main();
