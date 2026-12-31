// Run with Node 24: node --test tests/luv-ae.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { calculateOreYield, deviceUrl, displayName, endpointUrl, formatCircuit, itemSearchScore } from "../src/lib/luv-ae.ts";
import { buildHomeGraph, buildUnitGraph, graphEdgesWithLoops, layoutGraph } from "../src/lib/luv-ae-graph.ts";

const dataFile = name => readFileSync(new URL(`../public/works/luv-ae/${name}`, import.meta.url), "utf8");
const load = name => JSON.parse(dataFile(`${name}.json`));
const db = load("topology");
const graphs = load("graphs");
const { transport: tr, routes, stages } = db;
const all = [...tr.edges, ...tr.feeds, ...tr.pipes];
const items = new Map(routes.items.map((item, i) => [item.id, i]));
const gt = meta => `gregtech:gt.metaitem.01:${meta}`;
const bw = meta => `bartworks:gt.bwMetaGenerateddust:${meta}`;
const stock = "成品归仓";
const acidBath = "酸氢浸洗";
const hub = "分拣主网";
const draws = all.filter(e => e.via.endsWith("按需取用"));
const steps = new Map(["mono", "bast", "indium", "ps"].flatMap(key => db[key].steps.map(s => [`${key}:${s.line}`, s])));
const filters = Object.entries(stages)
	.filter(([, s]) => s.rule)
	.map(([stage, s]) => [stage, new RegExp(s.rule)]);
const matches = tag => filters.filter(([, rule]) => rule.test(tag)).map(([stage]) => stage);

function checkCard(cards, prefix, names, exact = false) {
	const index = exact ? cards.indexOf(prefix) : cards.findIndex(row => row.startsWith(prefix));
	assert.ok(index >= 0, prefix);
	assert.deepEqual(cards[index + 1].split("、").sort(), [...new Set(names)].sort(), prefix);
}

test("简体中文物品名与 GTNH 2.9.0 客户端的显示名一致，所有工序按同一 ID 取名", () => {
	const names = new Map();
	function verify(item) {
		if (item.id.startsWith("fluid:")) return;
		if (names.has(item.id)) assert.equal(item.name, names.get(item.id), item.id);
		else names.set(item.id, item.name);
	}
	for (const item of routes.items) verify(item);
	for (const ore of routes.raw) {
		assert.equal(ore.id, routes.items[ore.item].id);
		verify(ore);
	}
	for (const item of all) verify(item);
	for (const step of steps.values()) {
		for (const item of [...step.inputs, ...step.outputs]) verify(item);
	}
	assert.equal(names.size, 13025);
	assert.equal(names.get(gt(1509)), "小堆紫水晶粉");
	assert.equal(names.get("miscutils:itemDustSelenium:0"), "硒粉");
	assert.equal(names.get("miscutils:itemDustStrontiumOxide:0"), "氧化锶粉");
	assert.equal(names.get(gt(6830)), "洗净的方铅矿矿石");
	assert.equal(names.get(gt(5873)), "研磨沥青铀矿矿石");
	assert.equal(names.get(bw(10098)), "氯化锂粉");
	assert.equal(names.get(bw(11019)), "硫酸独居石粉");
	assert.equal(names.get(bw(11031)), "独居石罕土沉淀粉");
	assert.equal(names.get(bw(11047)), "氧化铕粉");
	assert.equal(names.get(bw(11050)), "氧化铕（III）粉");
	// GTNH 2.9.0, zh_CN, gregtech 5.09.54.265. Sorted UTF-8 rows from ItemStack.getDisplayName().
	const digest = createHash("sha256");
	for (const id of [...names.keys()].sort()) digest.update(`${id}\t${names.get(id)}\n`);
	assert.equal(digest.digest("hex"), "ac3a27e83fd95b4f7f49dad9eda5e16c0e4d2601dbdb8400a74cea3431232b80");
});

test("搜索兼容旧名与 PUA 鈇字形，精确的游戏名、矿典和 ID 优先", () => {
	const galena = routes.items[items.get(gt(6830))];
	const sulfate = all.find(e => e.id === bw(11019));
	for (const key of [galena.id, galena.tag, galena.name]) assert.equal(itemSearchScore(routes, galena, key.toLowerCase()), 3);
	assert.equal(itemSearchScore(routes, galena, "洗净方铅矿"), 2);
	assert.equal(itemSearchScore(routes, galena, "方铅矿 · 洗净矿"), 2);
	assert.equal(itemSearchScore(routes, sulfate, "独居石硫酸盐粉"), 2);
	assert.equal(itemSearchScore(routes, sulfate, "硫酸独居石粉"), 3);
	assert.equal(itemSearchScore(routes, sulfate, "硫酸独居石"), 1);
	assert.equal(itemSearchScore(routes, sulfate, "洗净方铅矿"), 0);
	assert.equal(displayName("粗\uE90A矿石"), "粗鈇矿石");
	assert.equal(displayName("粗铁矿石"), "粗铁矿石");
	const flerovium = routes.items.find(item => item.name.includes("\uE90A"));
	assert.ok(flerovium, "topology 应保留客户端原始 U+E90A 鈇字形");
	assert.equal(itemSearchScore(routes, flerovium, flerovium.name.toLowerCase()), 3);
	assert.equal(itemSearchScore(routes, flerovium, displayName(flerovium.name).toLowerCase()), 3);
	assert.equal(itemSearchScore(routes, flerovium, "鈇"), 1);
});

test("成品归仓接收成品粉、宝石（排除石英岩/紫水晶）、锭（含热锭）与粒，精确排除 70 种中间粉与虚恩全系并保留例外", () => {
	const rule = new RegExp(stages[stock].rule);
	assert.ok(stages[stock].rule.length <= 1024, `成品归仓规则长度 ${stages[stock].rule.length} 超过 1024 上限`);
	const excluded = new Set([
		"Acid-LeachedBastnasiteRareEarthOxides",
		"AcidicMonazitePowder",
		"AgarditeCd",
		"AgarditeLa",
		"AgarditeNd",
		"AgarditeY",
		"Alburnite",
		"Barite",
		"BariteRa",
		"BastnasiteRareEarthOxides",
		"BastnasiteRarerEarthOxides",
		"Cerite",
		"Cerium(III)Oxide",
		"Cerium-OxidisedRareEarthOxides",
		"CeriumDioxide",
		"Crocoite",
		"CryoliteF",
		"DeepIron",
		"DemicheleiteBr",
		"EuropiumOxide",
		"Florencite",
		"Fluorcaphite",
		"FluoriteF",
		"GadoliniteCe",
		"GadoliniteY",
		"Hafnia-ZirconiaBlend",
		"Hibonite",
		"Honeaite",
		"Ilmenite",
		"Irarsite",
		"Kashinite",
		"Lafossaite",
		"LanthaniteCe",
		"LanthaniteLa",
		"LanthanumChloride",
		"Lautarite",
		"Lepersonnite",
		"Miessiite",
		"Monazite",
		"MonaziteRareEarthFiltrate",
		"MonaziteRareEarthHydroxideConcentrate",
		"MonaziteSulfate",
		"NeodymiumOxide",
		"NeodymiumRareEarthConcentrate",
		"NeutralizedMonaziteRareEarthFiltrate",
		"NeutralizedUraniumFiltrate",
		"Nichromite",
		"Perroudite",
		"Pitchblende",
		"Polycrase",
		"Pyrochlore",
		"RedZircon",
		"Rutile",
		"SamaricRareEarthConcentrate",
		"SamaricResidue",
		"SamarskiteY",
		"SamarskiteYb",
		"SaturatedMonaziteRareEarth",
		"TerbiumNitrate",
		"Thorianite",
		"Thorium-PhosphateCake",
		"Thorium-PhosphateConcentrate",
		"UraniumFiltrate",
		"Xenotime",
		"Yttrialite",
		"Yttrocerite",
		"Zimbabweite",
		"Zircon",
		"Zirconolite",
		"Zirkelite"
	]);
	assert.equal(excluded.size, 70);
	for (const name of excluded) {
		// Monazite is itself excluded even though it is also a prefix of longer names.
		for (let i = 1; i <= name.length; i++) {
			const prefix = name.slice(0, i);
			assert.equal(rule.test(`dust${prefix}`), !excluded.has(prefix), prefix);
		}
		assert.ok(rule.test(`dust${name}Extra`), name);
	}
	for (const tag of [
		"dustImpureLanthanumChloride",
		"dustPurity",
		"dustImpurity",
		"dustCeriumIIIOxide",
		"dustUraninite",
		"dustSmallPyrochlore",
		"dustTinyPyrochlore",
		"gemMonazite",
		"gemPitchblende",
		"gemPyrochlore",
		"ingotIron",
		"ingotCopper",
		"ingotTitanium",
		"ingotHotTungsten",
		"ingotPitchblende",
		"ingotPyrochlore",
		"ingotMonazite",
		"ingotThorianite",
		"nuggetPitchblende",
		"nuggetPyrochlore",
		"nuggetThorianite",
		"quicksilver",
		"coal",
		"materialAspectShard",
		"sand"
	]) {
		assert.deepEqual(matches(tag), [stock], tag);
	}
	for (const tag of [
		"dustPure",
		"dustPureIron",
		"dustImpure",
		"dustImpureIron",
		"dustImpureLanthanumChlorideExtra",
		"dustiron",
		"gem1",
		"ingot",
		"ingot1",
		"ingotiron",
		"nugget",
		"coalDust",
		"sandstone",
		"xdustIron"
	]) {
		assert.ok(!rule.test(tag), tag);
	}
	assert.ok(dataFile("retrofit.md").includes(stages[stock].rule), "retrofit.md 成品归仓矿典表达式与 topology.json 不一致");
});

test("跨环节物品均走 AE 主网，常规分流和图纸不再绕行导管", () => {
	const allowed = new Set(["主网分拣", "成品按需取用", "主网补库"]);
	for (const e of all) {
		if (!e.fluid && e.source !== e.target) assert.ok(allowed.has(e.via), `${e.src} → ${e.dst} 走了${e.via}`);
		if (e.target === stock) {
			const item = routes.items[items.get(e.id)];
			assert.equal(item?.to, stock, e.id);
			assert.deepEqual(matches(item.tag), [stock], e.id);
		}
	}
	for (const e of tr.bulk) {
		for (const i of e.items) {
			const item = routes.items[i];
			assert.equal(item.to, e.target, item.id);
			assert.equal(e.via, item.id.startsWith("fluid:") ? "独立管道" : e.target === "异常检查" ? "源端留存" : "主网分拣", item.id);
		}
	}
	assert.deepEqual(new Set(Object.keys(graphs)), new Set(["home", ...Object.keys(stages)]));
	for (const [stage, graph] of Object.entries(graphs)) {
		const ids = new Set(graph.nodes.map(n => n.id));
		assert.equal(ids.size, graph.nodes.length, stage);
		for (const e of graph.edges) {
			assert.ok(ids.has(e.src) && ids.has(e.dst), `${stage} · ${e.src} → ${e.dst}`);
			assert.notEqual(e.kind, "direct", `${stage} · ${e.label}`);
			if (stage === "home" && e.kind !== "pipe" && e.kind !== "hold") assert.ok(e.src === hub || e.dst === hub, e.label);
		}
	}
});

test("总图与子图逐项对齐库存写入、主网补库和只读取料", () => {
	function line(stage, kind, src, dst, material) {
		const rows = graphs[stage].edges.filter(e => e.kind === kind && e.src === src && e.dst === dst);
		assert.equal(rows.length, 1, `${stage} · ${kind} · ${src} → ${dst}`);
		assert.ok(rows[0].detail.includes(material), `${stage} · ${src} → ${dst} 缺少 ${material}`);
		return rows[0];
	}
	assert.ok(!line("home", "item", hub, stock, stock).both);
	for (const e of tr.feeds.filter(e => !e.fluid)) {
		line("home", "feed", e.source, hub, e.name);
		line(stock, "feed", hub, "interface", e.name);
	}
	for (const e of draws) {
		const dose = `${e.name} ×${e.demand}`;
		line("home", "draw", e.source, hub, dose);
		line("home", "draw", hub, e.target, dose);
		line(e.source, "draw", e.source, hub, dose);
		line(e.target, "draw", hub, e.dst, dose);
	}
});

test("每道工序的固体投入均有实际来源，配方剂量与取料量一致", () => {
	for (const [ref, step] of steps) {
		for (const input of step.inputs.filter(m => !m.fluid)) {
			const incoming = all.filter(e => e.dst === ref && e.id === input.id);
			if (!incoming.length) {
				// The first digestion tanks receive crushed ore from ordinary bulk sorting (including bast:51331 hosted on Monazite digester).
				assert.ok(
					tr.bulk.some(e => e.target === tr.nodes[ref].stage && e.items.includes(items.get(input.id))),
					`${ref} 缺少 ${input.name}`
				);
			}
			for (const e of incoming) assert.equal(e.demand, input.qty, `${ref} · ${input.name}`);
		}
	}
});

test("10 条固体常供先补成品库存，仅成品归仓由 GT 2718 按需取料，方铅/闪锌直分特殊处理", () => {
	const feeds = tr.feeds.filter(e => !e.fluid);
	assert.equal(feeds.length, 10);
	assert.equal(draws.length, 13);
	for (const e of feeds) {
		assert.deepEqual([e.via, e.source, e.dst, e.target, e.mode], ["主网补库", "外部网络", stock, stock, "常供"]);
		assert.equal(e.consumer, tr.nodes[e.consumerRef].host);
		assert.equal(draws.filter(d => d.source === stock && d.id === e.id && d.dst === e.consumerRef && d.demand === e.demand).length, 1);
	}
	const stockDraws = draws.filter(e => e.source === stock);
	assert.equal(stockDraws.length, 13);
	assert.equal(new Set(stockDraws.map(e => e.id)).size, 11);
	assert.deepEqual(new Set(stockDraws.map(e => e.name)), new Set(stages[stock].network.readItems));
	for (const e of stockDraws) {
		assert.deepEqual([e.src, e.via, e.bus, e.target], [stock, "成品按需取用", 2718, tr.nodes[e.dst].host], e.name);
		assert.equal(e.demand, steps.get(e.dst).inputs.find(m => m.id === e.id)?.qty, e.name);
		assert.equal(routes.items[items.get(e.id)]?.to, stock, e.name);
	}
	assert.ok(!stages.洗净矿专存, "洗净矿专存环节已撤除");
	const indiumBulk = tr.bulk.find(e => e.source === "蒸馏水洗" && e.target === "特殊处理" && e.via === "主网分拣");
	assert.deepEqual(indiumBulk?.items.map(i => routes.items[i].id).sort(), [gt(6830), gt(6839)].sort());
	const leachSolids = steps.get("indium:39083").inputs.filter(m => !m.fluid);
	assert.deepEqual(
		new Map(leachSolids.map(m => [m.id, m.qty])),
		new Map([
			[gt(6830), 27],
			[gt(6839), 9]
		])
	);
});

test("碳粉、铕粉、氧化铕（III）粉和钙粉全部先归仓，再按配方取用", () => {
	for (const [id, src, dst, qty] of [
		[gt(2010), "mono:23128", "mono:24159", 1],
		[gt(2070), "mono:23129", "mono:38499", 1],
		[bw(11050), "mono:44989", "mono:38499", 5],
		[gt(2026), "bast:23022", "bast:24163", 1]
	]) {
		const out = tr.edges.filter(e => e.src === src && e.id === id);
		assert.deepEqual(
			out.map(e => [e.dst, e.via, e.qty, Boolean(e.recover)]),
			[[stock, "主网分拣", qty, false]],
			id
		);
		assert.ok(
			draws.some(e => e.id === id && e.dst === dst),
			id
		);
	}
});

test("九种粉只匹配电解（含烧绿石粉、红锆石粉与氟碳三粉），普通线和稀土线的同种粉使用同一配方", () => {
	const inputs = new Map([
		[gt(2520), ["dustMonazite", "mono:22981", 2, true]],
		[bw(18), ["dustThorianite", "mono:23026", 3, true]],
		[bw(11028), ["dustCerium(III)Oxide", "mono:22997", 5, true]],
		[bw(11047), ["dustEuropiumOxide", "mono:23129", 2, true]],
		[bw(11121), ["dustLanthanumChloride", "bast:23165", 4, true]],
		[bw(11122), ["dustNeodymiumOxide", "bast:22991", 5, true]],
		[bw(11127), ["dustTerbiumNitrate", "bast:22935", 5, true]],
		[gt(2607), ["dustPyrochlore", "indium:23029", 11, false]],
		[bw(19), ["dustRedZircon", "indium:23028", 6, true]]
	]);
	const inbound = tr.edges.filter(e => e.target === "电解" && !e.fluid);
	assert.deepEqual(new Set(inbound.map(e => e.id)), new Set([...inputs.entries()].filter(([, [, , , fromChain]]) => fromChain).map(([id]) => id)));
	for (const [id, [tag, dst, batch, fromChain]] of inputs) {
		assert.deepEqual(matches(tag), ["电解"]);
		if (fromChain) {
			const rows = inbound.filter(e => e.id === id).map(e => [e.dst, e.via, e.demand]);
			assert.ok(rows.length >= 1, tag);
			for (const row of rows) assert.deepEqual(row, [dst, "主网分拣", batch], tag);
		}
		const i = items.get(id);
		const item = routes.items[i];
		assert.ok(routes.lookup.includes(i), tag);
		assert.deepEqual([item.to, item.batch], ["电解", batch]);
		assert.deepEqual(
			item.outputs.map(o => [routes.items[o.item].id, o.n, o.chance]),
			steps.get(dst).outputs.map(o => [o.id, o.qty, o.chance])
		);
		if (!["dustMonazite", "dustThorianite", "dustPyrochlore", "dustRedZircon"].includes(tag)) continue;
		const sources = new Set(tr.bulk.filter(e => e.items.includes(i)).map(e => e.source));
		assert.ok(sources.has("末段粉碎") && sources.has("副粉离心"), tag);
	}
	for (const rawTag of ["rawOreThorianite", "rawOrePyrochlore", "rawOreRedZircon", "rawOreApatite", "rawOreTricalciumPhosphate"]) {
		assert.ok(routes.raw.find(o => o.tag === rawTag).path.includes("电解"), rawTag);
	}
	const rawPyro = routes.raw.find(o => o.tag === "rawOrePyrochlore");
	const pyroYield = new Map(calculateOreYield(routes, rawPyro.item, 100).map(y => [y.name, y.qty]));
	assert.ok(!pyroYield.has("烧绿石粉"), "粗烧绿石矿石产出的烧绿石粉应继续电解为钙粉、铌粉与氧");
	assert.equal(Math.round(pyroYield.get("钙粉") * 100) / 100, 36.36);
	assert.equal(Math.round(pyroYield.get("铌粉") * 100) / 100, 56.36);
	assert.equal(Math.round(pyroYield.get("氧") * 100) / 100, 127272.73);
	const rawRz = routes.raw.find(o => o.tag === "rawOreRedZircon");
	const rzYield = new Map(calculateOreYield(routes, rawRz.item, 100).map(y => [y.name, y.qty]));
	assert.ok(!rzYield.has("红锆石粉"), "粗红锆石矿石产出的红锆石粉应继续电解为锆粉、二氧化硅粉与氧");
	assert.equal(Math.round(rzYield.get("锆粉") * 100) / 100, 38.89);
	assert.equal(Math.round(rzYield.get("二氧化硅粉") * 100) / 100, 16.67);
	assert.equal(Math.round(rzYield.get("氧") * 100) / 100, 33333.33);
	assert.equal(routes.stats.matches.电解, 30);
	assert.equal(routes.stats.matches.脱水, 9);
	const rawBarite = routes.raw.find(o => o.tag === "rawOreBarite");
	const bariteYield = new Map(calculateOreYield(routes, rawBarite.item, 100).map(y => [y.name, y.qty]));
	assert.ok(!bariteYield.has("重晶石粉") && Math.round(bariteYield.get("钡粉") * 100) / 100 === 44.91);
});

test("流体专管遵循仅留闭环与专属液原则，全线单源输入、无余量回收且外供仅常供配 5 项首充", () => {
	const pipes = all.filter(e => e.fluid);
	assert.equal(pipes.length, 86);
	assert.equal(tr.pipes.length, 0);
	assert.equal(tr.edges.filter(e => e.fluid).length, 57);
	assert.equal(tr.feeds.filter(e => e.fluid).length, 29);
	assert.ok(all.every(e => !e.recover));
	for (const e of pipes) assert.equal(e.via, "独立管道", e.id);
	assert.equal(tr.bulk.filter(e => e.via === "独立管道").flatMap(e => e.items).length, 19);
	assert.ok(pipes.some(e => e.id === "fluid:chloromethane" && e.source === "副粉离心" && e.target === "电解"));
	assert.ok(pipes.some(e => e.id === "fluid:leadzincsolution" && e.source === "特殊处理" && e.target === "电解"));

	// 全线单源流体输入不变量：每道工序每种流体输入严格只有 1 条来源
	for (const [ref, step] of steps) {
		for (const input of step.inputs.filter(m => m.fluid)) {
			assert.equal(pipes.filter(e => e.dst === ref && e.id === input.id).length, 1, `${ref} · ${input.name}`);
		}
	}

	// 过硫酸钠浸洗与酸氢浸洗：取消制药储氢罐，副产氢直排流体回收，酸氢浸洗由外部网络常供直拉氢、氢氯酸与氢氟酸
	const hasPipe = (model, src, dst, label) => model.edges.some(e => e.src === src && e.dst === dst && e.kind === "pipe" && e.label === label);
	const psModel = buildUnitGraph(db, graphs.过硫酸钠浸洗, "过硫酸钠浸洗");
	assert.ok(!psModel.nodes.some(n => n.id.includes("制药储氢罐")));
	assert.ok(hasPipe(psModel, "过硫酸钠浸洗-工业电解机-1号", "out:流体回收", "氢"));
	assert.ok(hasPipe(psModel, "过硫酸钠浸洗-工业电解机-2号", "out:流体回收", "氢"));
	assert.ok(hasPipe(psModel, "过硫酸钠浸洗-工业电解机-1号", "过硫酸钠浸洗-大型化学反应釜-1号", "氧"));
	assert.ok(hasPipe(psModel, "过硫酸钠浸洗-大型化学反应釜-2号", "过硫酸钠浸洗-大型化学反应釜-1号", "水"));
	assert.ok(!pipes.some(e => e.source === "过硫酸钠浸洗" && e.target === acidBath));

	const flModel = buildUnitGraph(db, graphs[acidBath], acidBath);
	assert.ok(!flModel.nodes.some(n => n.id.includes("制药储氢罐")));
	assert.ok(hasPipe(flModel, "in:外部网络", `${acidBath}-工业化学浸洗机-1号`, "氢"));
	assert.ok(hasPipe(flModel, "in:外部网络", `${acidBath}-工业化学浸洗机-1号`, "氢氯酸"));
	assert.ok(hasPipe(flModel, "in:外部网络", `${acidBath}-工业化学浸洗机-1号`, "氢氟酸"));

	// 电解 → 独居石处理断管，氯/氢直排流体回收；独居石高炉氯与大化反-2号氢由外部网络常供
	assert.ok(!pipes.some(e => e.source === "电解" && e.target === "独居石处理"));
	const monoCh3cl = tr.edges.filter(e => e.src === "mono:23128" && e.fluid).map(e => [e.dst, e.id, e.qty]);
	assert.deepEqual(monoCh3cl, [
		["流体回收", "fluid:chlorine", 1000],
		["流体回收", "fluid:hydrogen", 3000]
	]);
	assert.ok(tr.feeds.some(e => e.dst === "mono:24160" && e.id === "fluid:chlorine" && e.mode === "常供"));
	assert.ok(tr.feeds.some(e => e.dst === "mono:38498" && e.id === "fluid:hydrogen" && e.mode === "常供"));

	// 氟碳镧铈：化学脱水机 III 水直排流体回收，无外部氢氟酸常供（首充氟硅酸钠后由通氟氧化自产闭环）
	const dehydratorWater = tr.edges.filter(e => e.src === "bast:57391" && e.fluid).map(e => [e.dst, e.id, e.qty]);
	assert.deepEqual(dehydratorWater, [["流体回收", "fluid:water", 2000]]);
	assert.ok(!tr.feeds.some(e => e.target === "氟碳镧铈矿处理" && e.id === "fluid:hydrofluoricacid_gt5u"));

	const home = buildHomeGraph(db, graphs.home);
	assert.ok(home.edges.some(e => e.src === "过硫酸钠浸洗" && e.dst === "流体回收" && e.kind === "pipe" && e.label.includes("氢")));
	assert.ok(
		home.edges.some(e => e.src === "外部网络" && e.dst === acidBath && e.kind === "pipe" && e.label.includes("氢") && e.label.includes("氢氯酸"))
	);
	assert.ok(!home.edges.some(e => e.src === "过硫酸钠浸洗" && e.dst === acidBath));
	assert.ok(!home.edges.some(e => e.src === "电解" && e.dst === "独居石处理"));

	// 外部供给表仅留“常供”模式，5 项一次性首充闭环物不进入常供线（全站仅独居石 1 处氯化铵首充）
	assert.deepEqual(db.supply.modes, { 常供: "按消耗供给" });
	assert.equal(db.supply.materials.length, 22);
	assert.equal(db.supply.edges.length, 39);
	assert.ok(db.supply.edges.every(e => e.mode === "常供"));
	assert.ok(tr.feeds.every(e => e.mode === "常供"));
	assert.deepEqual(
		db.supply.priming.map(p => [p.ref, p.id, p.fluid]),
		[
			["ps:39156", "fluid:water", true],
			["mono:38498", "fluid:ammonium chloride", true],
			["mono:38499", gt(2070), false],
			["bast:39742", "fluid:sodiumfluorosilicate", true],
			["bast:24163", gt(2026), false]
		]
	);
	for (const p of db.supply.priming) {
		assert.ok(!tr.feeds.some(f => f.id === p.id && (f.dst === p.ref || f.consumerRef === p.ref)), `${p.ref} · ${p.name}`);
	}
});

test("同配置并机合一，复用配方仍在同一组，异用途设备独立", () => {
	for (const stage of ["热力离心", "蒸馏水洗"]) {
		const model = buildUnitGraph(db, graphs[stage], stage);
		const machines = model.nodes.filter(n => n.role === "machine");
		assert.deepEqual(stages[stage].network.parallel, ["1.1", "1.2", "1.3"]);
		const group = `${stage}-${stages[stage].setup.machine}-1.1–1.3号`;
		assert.deepEqual(
			machines.map(n => n.id),
			[group]
		);
		assert.ok(machines[0].general);
		if (stage === "热力离心") assert.ok(machines[0].refs.includes("mono:45605"));
		assert.ok(model.edges.some(e => e.dst === group && e.src === "interface"));
		assert.ok(model.edges.some(e => e.src === group && e.dst === "out:分拣主网"));
	}
	const model = buildUnitGraph(db, graphs.电解, "电解");
	const machines = model.nodes.filter(n => n.role === "machine");
	assert.deepEqual(machines.map(n => n.id).sort(), ["电解-工业电解机-1号", "电解-工业电解机-2号"]);
	const second = "电解-工业电解机-2号";
	const inputs = model.edges.filter(e => e.dst === second && e.kind === "item");
	assert.equal(inputs.length, 1);
	assert.equal(inputs[0].src, "interface");
	assert.equal(inputs[0].label, "");
	for (const dose of [
		"独居石粉 ×2",
		"方钍石粉 ×3",
		"氧化铈（III）粉 ×5",
		"氧化铕粉 ×2",
		"烧绿石粉 ×11",
		"红锆石粉 ×6",
		"氯化镧粉 ×4",
		"氧化钕粉 ×5",
		"硝酸铽粉 ×5"
	]) {
		assert.ok(inputs[0].detail.includes(dose), dose);
	}
	const outputs = model.edges.filter(e => e.src === second && e.kind !== "pipe");
	assert.deepEqual(
		outputs.map(e => e.dst),
		["out:分拣主网"]
	);
});

test("ME 接口到每个实际去向只有一支箭头，单一去向省略标签，多去向保留过滤品种", () => {
	const branches = { 筛矿: 2, 气冰提取: 7, 异常检查: 0 };
	for (const stage of Object.keys(stages)) {
		const model = buildUnitGraph(db, graphs[stage], stage);
		const fromPort = e => e.src === "interface" && e.kind === "item";
		const flows = model.edges.filter(fromPort);
		assert.equal(flows.length, branches[stage] ?? 1, stage);
		assert.equal(new Set(flows.map(e => e.dst)).size, flows.length, stage);
		for (const e of flows) {
			assert.ok(e.detail.trim(), e.dst);
			if (flows.length === 1) assert.equal(e.label, "", stage);
			else assert.ok(e.label.trim(), e.dst);
		}
		const arrows = layoutGraph(model).edges.filter(fromPort);
		assert.equal(arrows.length, flows.length, stage);
		for (const arrow of arrows) assert.equal(arrow.heads.length, 1, arrow.dst);
		for (const e of tr.edges.filter(e => e.target === stage && e.via === "主网分拣" && tr.nodes[e.dst])) {
			const wire = flows.find(w => w.dst === (stages[stage].network.itemSubnet ? "subnet" : tr.nodes[e.dst].device));
			assert.ok(wire?.detail.includes(e.name), `${stage} · ${e.name}`);
			if (flows.length > 1) assert.ok(wire.label.includes(e.name), `${stage} · ${e.name}`);
		}
		if (stage === "气冰提取") {
			for (const [i, gas] of stages[stage].network.gases.entries()) {
				const wire = flows.find(e => e.dst.endsWith(`-${i + 1}号`));
				assert.ok(wire?.label.includes(gas), gas);
			}
		}
	}
});

function monaziteTransfers() {
	const stage = "独居石处理";
	// The first digestion recipe gets crushed ore from bulk sorting, outside transport.edges.
	const dst = "mono:51330";
	const ore = steps.get(dst).inputs.find(m => !m.fluid);
	const bulk = tr.bulk.find(e => e.target === stage && e.source === "初段粉碎");
	assert.deepEqual(
		bulk.items.map(i => routes.items[i].id),
		[ore.id]
	);
	return {
		incoming: [{ ...ore, dst }, ...tr.edges.filter(e => e.target === stage && e.via === "主网分拣")],
		internal: tr.edges.filter(e => e.source === stage && e.target === stage && e.via === "子网物品"),
		outgoing: tr.edges.filter(e => e.source === stage && e.via === "主网分拣")
	};
}

function bastnasiteTransfers() {
	const stage = "氟碳镧铈矿处理";
	const dst = "bast:51331";
	const ore = steps.get(dst).inputs.find(m => !m.fluid);
	const bulk = tr.bulk.find(e => e.target === stage && e.source === "初段粉碎");
	assert.deepEqual(
		bulk.items.map(i => routes.items[i].id),
		[ore.id]
	);
	return {
		incoming: [{ ...ore, dst }, ...tr.edges.filter(e => e.target === stage && e.via === "主网分拣")],
		internal: tr.edges.filter(e => e.source === stage && e.target === stage && e.via === "子网物品"),
		outgoing: tr.edges.filter(e => e.source === stage && e.via === "主网分拣")
	};
}

test("独居石子网的三组实物白名单互斥，3 张分区元件、发信器门控与 GT 358 磁通量效应监视器一致", () => {
	const flows = monaziteTransfers();
	const config = stages.独居石处理.network.itemSubnet;
	const cards = dataFile("filters.txt").split(/\r?\n/);
	const checklist = dataFile("retrofit.md");
	const checklistLines = checklist.split(/\r?\n/);
	for (const [key, rows] of Object.entries(flows)) {
		assert.deepEqual(config[key].toSorted(), [...new Set(rows.map(e => e.name))].sort(), key);
	}
	const cached = [...config.incoming, ...config.internal];
	assert.equal(new Set([...cached, ...config.outgoing]).size, 21);
	assert.equal(
		new Set(
			Object.values(flows)
				.flat()
				.map(e => e.id)
		).size,
		21
	);
	assert.ok(config.outgoing.includes("氧化铕（III）粉") && !cached.includes("氧化铕（III）粉"));

	// P0-4: 3 张分区 16k 存储元件 + 元件 2/3 均等分配卡 + ME标准发信器（硫酸独居石粉 >= 128）
	assert.equal(config.cells.length, 3);
	assert.deepEqual(
		config.cells.map(c => [c.items.length, Boolean(c.equalDistribution)]),
		[
			[1, false],
			[4, true],
			[6, true]
		]
	);
	assert.deepEqual(config.cells.flatMap(c => c.items).sort(), cached.toSorted());
	for (const cell of config.cells) {
		checkCard(cards, cell.label, cell.items, true);
		const row = checklistLines.find(line => line.includes(cell.label));
		assert.ok(row?.includes(cell.items.join("、")), cell.label);
	}
	checkCard(cards, "独居石子网 · 回主网只写存储总线", config.outgoing);
	assert.ok(checklist.includes(config.outgoing.join("、")), "retrofit.md 缺少独居石 10 种回主网白名单");
	assert.deepEqual(
		[config.gate.item, config.gate.threshold, config.gate.target, config.gate.device],
		["硫酸独居石粉", 128, "独居石处理-溶解罐-1号", "ME标准发信器"]
	);
	assert.deepEqual([config.channels, config.terminalChannels, config.mainChannels], [18, 19, 6]);

	const byDevice = Map.groupBy([...flows.incoming, ...flows.internal], e => tr.nodes[e.dst].device);
	assert.equal(byDevice.size, 6);
	for (const [device, rows] of byDevice)
		checkCard(
			cards,
			`${device} · 子网`,
			rows.map(e => e.name)
		);

	// P1-2: 磁通量效应监视器（GT 358）替代 EV 单方块
	const sepNode = tr.nodes["mono:44989"];
	const sepStep = steps.get("mono:44989");
	assert.equal(sepNode.device, "独居石处理-磁通量效应监视器-1号");
	assert.equal(sepStep.setup.machine, "磁通量效应监视器");
	assert.equal(sepStep.setup.meta, 358);
	assert.ok(sepStep.setup.mode.includes("钢制电磁铁"));
});

test("独居石子网汇集 5 种来料和 6 种中间品，按设备分流并统一外送 10 种产物", () => {
	const stage = "独居石处理";
	const model = buildUnitGraph(db, graphs[stage], stage);
	const { edges, nodes } = model;
	assert.deepEqual(
		nodes.filter(n => n.id === "subnet").map(n => n.role),
		["hub"]
	);
	assert.deepEqual([tr.edges.length, tr.pipes.length, tr.feeds.length, tr.bulk.length], [157, 0, 39, 52]);
	const { incoming, internal, outgoing } = monaziteTransfers();
	assert.deepEqual([incoming.length, internal.length, outgoing.length], [6, 6, 11]);
	assert.deepEqual(
		[incoming, internal, outgoing].map(rows => new Set(rows.map(e => e.name)).size),
		[5, 6, 10]
	);
	const itemEdges = edges.filter(e => e.kind === "item");
	assert.deepEqual(
		new Set(itemEdges.map(e => `${e.src} → ${e.dst}`)),
		new Set([`in:${hub} → interface`, "interface → subnet", `subnet → out:${hub}`])
	);
	assert.equal(itemEdges.length, 3);
	const inlet = itemEdges.find(e => e.src === "interface");
	const outlet = itemEdges.find(e => e.src === "subnet");
	assert.equal(inlet.label, "");
	for (const e of incoming) assert.ok(inlet.detail.includes(e.name), e.name);
	for (const e of outgoing) assert.ok(outlet.detail.includes(e.name), e.name);

	const wires = edges.filter(e => e.kind === "subnet");
	const sends = wires.filter(e => e.src === "subnet");
	const returns = wires.filter(e => e.dst === "subnet");
	assert.deepEqual([wires.length, sends.length, returns.length], [14, 6, 8]);
	assert.equal(new Set(sends.map(e => e.dst)).size, sends.length);
	assert.equal(new Set(returns.map(e => e.src)).size, returns.length);
	for (const e of [...incoming, ...internal]) {
		const wire = sends.find(w => w.dst === tr.nodes[e.dst].device);
		assert.ok(wire?.label.includes(e.name) && wire.detail.includes(e.name), e.name);
	}
	for (const e of [...outgoing, ...internal]) {
		const wire = returns.find(w => w.src === tr.nodes[e.src].device);
		assert.ok(wire?.detail.includes(e.name), e.name);
	}
});

test("氟碳镧铈矿子网三组实物白名单互斥，B2+ 3 张分区元件 [1,1,9]、发信器门控、GT 815/625 与全图对齐", () => {
	const stage = "氟碳镧铈矿处理";
	const flows = bastnasiteTransfers();
	const config = stages[stage].network.itemSubnet;
	const cards = dataFile("filters.txt").split(/\r?\n/);
	const checklist = dataFile("retrofit.md");
	const checklistLines = checklist.split(/\r?\n/);

	assert.deepEqual([flows.incoming.length, flows.internal.length, flows.outgoing.length], [5, 6, 8]);
	for (const [key, rows] of Object.entries(flows)) {
		assert.deepEqual(config[key].toSorted(), [...new Set(rows.map(e => e.name))].sort(), key);
	}
	const cached = [...config.incoming, ...config.internal];
	assert.equal(cached.length, 11);
	assert.equal(config.outgoing.length, 8);
	assert.equal(new Set([...cached, ...config.outgoing]).size, 19);
	assert.equal(
		new Set(
			Object.values(flows)
				.flat()
				.map(e => e.id)
		).size,
		19
	);

	// B2+: 3 张分区存储元件 [1, 1, 9] + 元件 3 均等分配卡 + ME标准发信器（硝酸铵粉 >= 256 停化学脱水机 III-1号）
	assert.equal(config.cells.length, 3);
	assert.deepEqual(
		config.cells.map(c => [c.items.length, Boolean(c.equalDistribution)]),
		[
			[1, false],
			[1, false],
			[9, true]
		]
	);
	assert.deepEqual(config.cells.flatMap(c => c.items).sort(), cached.toSorted());
	for (const cell of config.cells) {
		checkCard(cards, cell.label, cell.items, true);
		const row = checklistLines.find(line => line.includes(cell.label));
		assert.ok(row?.includes(cell.items.join("、")), cell.label);
	}
	checkCard(cards, "氟碳镧铈矿子网 · 回主网只写存储总线", config.outgoing);
	assert.ok(checklist.includes(config.outgoing.join("、")), "retrofit.md 缺少氟碳镧铈矿 8 种回主网白名单");
	assert.deepEqual(
		[config.gate.item, config.gate.threshold, config.gate.target, config.gate.device],
		["硝酸铵粉", 256, "氟碳镧铈矿处理-化学脱水机 III-1号", "ME标准发信器"]
	);
	assert.deepEqual([config.channels, config.terminalChannels, config.mainChannels], [16, 17, 6]);

	const byDevice = Map.groupBy([...flows.incoming, ...flows.internal], e => tr.nodes[e.dst].device);
	assert.equal(byDevice.size, 6);
	for (const [device, rows] of byDevice) {
		const prefix = device === "独居石处理-煮解池-1号" ? `${device} · 氟碳子网` : `${device} · 子网`;
		checkCard(
			cards,
			prefix,
			rows.map(e => e.name)
		);
	}

	// 子图节点与子网连线：3 条主网边 + 12 条本地子网边（5 发出 + 7 回送；bast:51331 跨挂独居石-煮解池-1号）
	const model = buildUnitGraph(db, graphs[stage], stage);
	assert.deepEqual(
		model.nodes.filter(n => n.id === "subnet").map(n => n.role),
		["hub"]
	);
	const itemEdges = model.edges.filter(e => e.kind === "item");
	assert.deepEqual(
		new Set(itemEdges.map(e => `${e.src} → ${e.dst}`)),
		new Set([`in:${hub} → interface`, "interface → subnet", `subnet → out:${hub}`])
	);
	assert.equal(itemEdges.length, 3);
	const inlet = itemEdges.find(e => e.src === "interface");
	const outlet = itemEdges.find(e => e.src === "subnet");
	assert.equal(inlet.label, "");
	for (const e of flows.incoming) assert.ok(inlet.detail.includes(e.name), e.name);
	assert.ok(inlet.detail.includes("独居石处理-煮解池-1号"), "氟碳来料入库应注明跨挂独居石处理-煮解池-1号");
	for (const name of config.outgoing) assert.ok(outlet.detail.includes(name), name);

	const wires = model.edges.filter(e => e.kind === "subnet");
	const sends = wires.filter(e => e.src === "subnet");
	const returns = wires.filter(e => e.dst === "subnet");
	assert.deepEqual([wires.length, sends.length, returns.length], [12, 5, 7]);
	assert.equal(new Set(sends.map(e => e.dst)).size, sends.length);
	assert.equal(new Set(returns.map(e => e.src)).size, returns.length);
	for (const e of [...flows.incoming, ...flows.internal]) {
		if (tr.nodes[e.dst].host !== stage) {
			assert.equal(e.dst, "bast:51331");
			assert.equal(tr.nodes[e.dst].device, "独居石处理-煮解池-1号");
			continue;
		}
		const wire = sends.find(w => w.dst === tr.nodes[e.dst].device);
		assert.ok(wire?.label.includes(e.name) && wire.detail.includes(e.name), e.name);
	}
	for (const e of [...flows.outgoing, ...flows.internal]) {
		const wire = returns.find(w => w.src === tr.nodes[e.src].device);
		assert.ok(wire?.detail.includes(e.name), e.name);
	}

	// B2+: 单方块化学脱水机 III（GT 815，可选降级 IV GT 814）替代多方块真空干燥炉（bast:51493）
	assert.ok(!steps.has("bast:51493"));
	const dehydratorNode = tr.nodes["bast:57391"];
	const dehydratorStep = steps.get("bast:57391");
	assert.equal(dehydratorNode.device, "氟碳镧铈矿处理-化学脱水机 III-1号");
	assert.equal(dehydratorStep.setup.machine, "化学脱水机 III");
	assert.equal(dehydratorStep.setup.meta, 815);
	assert.equal(dehydratorStep.setup.circuit, 8);
	assert.ok(dehydratorStep.setup.note.includes("GT 814") && dehydratorStep.setup.note.includes("0 AE 频道"));

	// P0-6: 进阶流体加热器 IV（GT 625）替代 MV（GT 622）
	const heaterNode = tr.nodes["bast:41583"];
	const heaterStep = steps.get("bast:41583");
	assert.equal(heaterNode.device, "氟碳镧铈矿处理-进阶流体加热器 IV-1号");
	assert.equal(heaterStep.setup.machine, "进阶流体加热器 IV");
	assert.equal(heaterStep.setup.meta, 625);
	assert.ok(heaterStep.setup.note.includes("GT 11200"));

	// P1-7: 氟碳镧铈矿线禁止再出现“2 号釜”漂移表述
	assert.ok(!dataFile("bastnasite.csv").includes("2 号釜"));
	assert.ok(!JSON.stringify(graphs[stage]).includes("2 号釜"));
	for (const e of tr.edges.filter(e => e.source === stage || e.target === stage)) {
		assert.ok(!(e.note ?? "").includes("2 号釜"), `${e.src} → ${e.dst}`);
	}
	for (const csv of ["transport.csv", "fluid-pipes.csv"]) {
		const bastRows = dataFile(csv)
			.split(/\r?\n/)
			.filter(row => row.includes("氟碳镧铈"));
		for (const row of bastRows) assert.ok(!row.includes("2 号釜"), `${csv}: ${row}`);
	}
});

test("氯化铈粉经独居石子网回送同机，独立流体回路及主网取料不变", () => {
	const graph = layoutGraph(buildUnitGraph(db, graphs.独居石处理, "独居石处理"));
	const local = graph.edges.filter(e => e.kind === "subnet");
	for (const e of local) assert.equal(e.heads.length, 1, e.label);
	const powder = tr.edges.find(e => e.src === "mono:38498" && e.dst === "mono:38493");
	assert.deepEqual([powder.name, powder.via, powder.qty, powder.demand], ["氯化铈粉", "子网物品", 4, 8]);
	const machine = tr.nodes[powder.src].device;
	assert.equal(machine, tr.nodes[powder.dst].device);
	const produced = local.find(e => e.src === machine && e.dst === "subnet");
	const consumed = local.find(e => e.src === "subnet" && e.dst === machine);
	assert.match(produced.detail, /氯化铈粉[^\n]*×4/);
	assert.match(consumed.detail, /氯化铈粉[^\n]*×8/);
	const loops = graph.nodes.flatMap(n => n.loops ?? []);
	assert.deepEqual(loops.map(e => e.label).sort(), ["氨", "氯化铵", "氢氯酸", "硝酸铵溶液"].sort());
	assert.ok(loops.every(e => e.kind === "pipe"));
	assert.equal(graph.edges.filter(e => e.kind === "pipe").length, 23);
	assert.equal(graph.edges.filter(e => e.kind === "draw" && e.src === `in:${hub}`).length, 4);
});

test("ME 接口合线不影响主网取料、流体专管与回主网分拣", () => {
	const edges = Object.keys(stages).flatMap(stage => buildUnitGraph(db, graphs[stage], stage).edges);
	const pipes = edges.filter(e => e.kind === "pipe");
	const pulls = edges.filter(e => e.kind === "draw" && e.src === `in:${hub}`);
	const returns = edges.filter(e => e.kind === "item" && e.dst === `out:${hub}`);
	assert.deepEqual([pipes.length, pulls.length, returns.length], [94, 11, 16]);
	for (const e of [...pipes, ...pulls, ...returns]) assert.ok(e.label.trim() && e.detail.trim(), `${e.src} → ${e.dst}`);
	for (const e of draws) {
		const wire = pulls.find(w => w.dst === tr.nodes[e.dst].device);
		assert.ok(wire?.detail.includes(`${e.name} ×${e.demand}`), e.dst);
	}
});

test("显示层所有工序均有唯一宿主，跨环节固体边仅在主网进出", () => {
	const refs = [];
	for (const [stage, raw] of Object.entries(load("graphs"))) {
		const model = stage === "home" ? buildHomeGraph(db, raw) : buildUnitGraph(db, raw, stage);
		const graph = layoutGraph(model);
		const ids = new Set(graph.nodes.map(n => n.id));
		assert.equal(ids.size, graph.nodes.length);
		for (const n of graph.nodes) {
			for (const ref of n.refs ?? []) {
				assert.equal(tr.nodes[ref].host, stage);
				refs.push(ref);
			}
		}
		for (const e of graph.edges) {
			assert.ok(ids.has(e.src) && ids.has(e.dst));
			assert.doesNotMatch(e.d, /NaN|undefined/);
			if (e.kind === "pipe" || e.kind === "hold") continue;
			if (stage === "home") assert.ok([e.src, e.dst].includes("分拣主网"));
			else {
				if (e.src.startsWith("in:")) assert.equal(e.src, "in:分拣主网");
				if (e.dst.startsWith("out:")) assert.equal(e.dst, "out:分拣主网");
			}
		}
	}
	assert.deepEqual(refs.sort(), Object.keys(tr.nodes).sort());
});

test("施工清单、下载配置与网页图纸一致", () => {
	const cards = dataFile("filters.txt").split(/\r?\n/);
	const checklist = dataFile("retrofit.md");
	const settings = dataFile("process-settings.csv");
	for (const [stage, info] of Object.entries(stages)) {
		if (info.rule) assert.ok(cards.includes(info.rule), stage);
		if (["电解", "副粉离心", acidBath, "氟碳镧铈矿处理", stock].includes(stage)) assert.ok(checklist.includes(info.rule), stage);
		if (info.network.readItems) {
			const list = info.network.readItems.join("、");
			assert.ok(cards.includes(list) && checklist.includes(list));
		}
		if (info.network.parallel) assert.ok(settings.includes(info.network.machine));
	}
	const devices = new Set(draws.map(e => tr.nodes[e.dst].device));
	assert.equal(devices.size, 11);
	const rows = settings.split(/\r?\n/).filter(row => row.includes("GT 2718"));
	assert.equal(rows.length, devices.size);
	for (const e of draws) {
		const device = tr.nodes[e.dst].device;
		assert.ok(
			rows.some(row => row.includes(device) && row.includes(`${e.name} ×${e.demand}`)),
			device
		);
	}
});

test("锑和钍只换洗剂，铀-238 仍水洗并热力离心，四种洗净矿经洁净粉进普通离心机", () => {
	const path = suffix => routes.raw.find(r => r.tag === `rawOre${suffix}`).path.filter(p => p !== hub);
	const recipe = tag => routes.items.find(m => m.tag === tag);
	const product = o => [routes.items[o.item].tag, o.n, o.chance];
	for (const [ore, powder, chance] of [
		["Antimony", "dustZinc", 7000],
		["Thorium", "dustUranium", 3000]
	]) {
		const wash = recipe(`crushed${ore}`);
		assert.deepEqual(matches(wash.tag), ["过硫酸钠浸洗"]);
		assert.deepEqual(path(ore), ["初段粉碎", "过硫酸钠浸洗", "热力离心", "末段粉碎", stock]);
		assert.deepEqual(
			wash.inputs.map(o => [routes.items[o.item].id, o.n]),
			[["fluid:sodiumpersulfate", 100]]
		);
		assert.deepEqual(product(wash.outputs[1]), [powder, 1, chance]);
	}
	assert.deepEqual(path("Uranium"), ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", stock]);
	assert.deepEqual(matches("crushedUranium"), ["蒸馏水洗"]);
	assert.deepEqual(matches("crushedPurifiedUranium"), ["热力离心"]);
	for (const [ore, byproduct] of [
		["Pitchblende", "dustUranium"],
		["Uraninite", "dustThorium"],
		["Tantalite", "dustNiobium"]
	]) {
		const isPitchblende = ore === "Pitchblende";
		const expectedPath = ["初段粉碎", "蒸馏水洗", "末段粉碎", "副粉离心", ...(isPitchblende ? ["副粉离心"] : []), stock];
		assert.deepEqual(path(ore), expectedPath);
		const purified = recipe(`crushedPurified${ore}`);
		assert.deepEqual(matches(purified.tag), ["末段粉碎"]);
		assert.deepEqual(purified.outputs.map(product), [
			[`dustPure${ore}`, 1, 10000],
			[byproduct, 1, 1000]
		]);
		assert.deepEqual(matches(`dustPure${ore}`), ["副粉离心"]);
		assert.deepEqual(recipe(`dustPure${ore}`).outputs.map(product), [
			[`dust${ore}`, 1, 10000],
			[byproduct, 1, 1111]
		]);
		assert.deepEqual(matches(`dust${ore}`), [isPitchblende ? "副粉离心" : stock]);
	}
	// 深渊铁改走磨磨离，深渊铁粉回流副粉离心（30,720 EU/t LuV）产铁粉 ×3 + 三元金属粉 ×1
	assert.deepEqual(path("DeepIron"), ["初段粉碎", "末段粉碎", "副粉离心", "副粉离心", stock]);
	assert.deepEqual(matches("crushedDeepIron"), ["末段粉碎"]);
	assert.deepEqual(matches("dustDeepIron"), ["副粉离心"]);
	const deepIronYield = new Map(calculateOreYield(routes, routes.raw.find(r => r.tag === "rawOreDeepIron").item, 100).map(y => [y.name, y.qty]));
	assert.equal(deepIronYield.get("铁粉"), 150);
	assert.equal(Math.round(deepIronYield.get("三元金属粉") * 100) / 100, 97.22);
	assert.equal(stages.副粉离心.setup.eut, 30720);
	assert.ok(stages.副粉离心.setup.minEnergy.includes("1× LuV"));
	// 钚-239 走磨磨离
	assert.deepEqual(path("Plutonium"), ["初段粉碎", "末段粉碎", "副粉离心", stock]);
	assert.deepEqual(matches("crushedPlutonium"), ["末段粉碎"]);
});

test("沥青铀矿经主网回流副粉离心二次离心，晶质铀矿粉保留归仓供合成特种陶瓷粉", () => {
	// 1. 沥青铀矿（routes.items[10942]）路由与配方校验
	const pitchIdx = items.get(gt(2873));
	assert.equal(pitchIdx, 10942);
	const pitch = routes.items[pitchIdx];
	assert.deepEqual([pitch.name, pitch.tag, pitch.to, pitch.batch], ["沥青铀矿", "dustPitchblende", "副粉离心", 5]);
	assert.deepEqual(matches("dustPitchblende"), ["副粉离心"]);
	assert.ok(routes.lookup.includes(pitchIdx));
	assert.deepEqual(pitch.inputs, []);
	assert.deepEqual(
		pitch.outputs.map(o => [routes.items[o.item].id, routes.items[o.item].tag, o.n, o.chance]),
		[
			[gt(2922), "dustUraninite", 3, 10000],
			[gt(2096), "dustThorium", 1, 10000],
			[gt(2089), "dustLead", 1, 10000]
		]
	);

	// 2. 晶质铀矿粉不作进一步离心，留在成品归仓用于合成特种陶瓷粉
	const uranIdx = items.get(gt(2922));
	const uran = routes.items[uranIdx];
	assert.deepEqual([uran.name, uran.tag, uran.to], ["晶质铀矿粉", "dustUraninite", stock]);
	assert.deepEqual(matches("dustUraninite"), [stock]);
	assert.deepEqual(uran.outputs, []);
	const rawUran = routes.raw.find(r => r.tag === "rawOreUraninite");
	const uranPath = rawUran.path.filter(p => p !== hub);
	assert.deepEqual(uranPath, ["初段粉碎", "蒸馏水洗", "末段粉碎", "副粉离心", stock]);
	assert.ok(rawUran.note?.includes("特种陶瓷粉"), "rawOreUraninite.note 应说明保留用于合成特种陶瓷粉");

	// 3. 粗沥青铀矿两次进副粉离心，以及 calculateOreYield 每 100 份期望产出
	const rawPitch = routes.raw.find(r => r.tag === "rawOrePitchblende");
	const pitchPath = rawPitch.path.filter(p => p !== hub);
	assert.deepEqual(pitchPath, ["初段粉碎", "蒸馏水洗", "末段粉碎", "副粉离心", "副粉离心", stock]);
	assert.deepEqual(
		new Map(calculateOreYield(routes, rawPitch.item, 100).map(y => [y.name, y.qty])),
		new Map([
			["石头粉", 250],
			["晶质铀矿粉", 120],
			["钍粉", 67.22],
			["铀-238粉", 42.22],
			["铅粉", 40]
		])
	);
	assert.deepEqual(
		new Map(calculateOreYield(routes, rawUran.item, 100).map(y => [y.name, y.qty])),
		new Map([
			["石头粉", 250],
			["晶质铀矿粉", 200],
			["钍粉", 42.22],
			["铀-238粉", 27.22]
		])
	);

	// 4. 统计计数、bulk 主网回流边、filters.txt 与 retrofit.md 同步校验
	assert.equal(routes.stats.matches.副粉离心, 674);
	assert.equal(routes.stats.matches[stock], 3735);
	assert.equal(routes.stats.recipes, 12348);
	assert.equal(routes.stats.lookup, 12077);
	assert.ok(tr.bulk.some(e => e.source === "末段粉碎" && e.target === "副粉离心" && e.via === "主网分拣" && e.items.includes(pitchIdx)));
	assert.ok(tr.bulk.some(e => e.source === "副粉离心" && e.target === "副粉离心" && e.via === "主网分拣" && e.items.includes(pitchIdx)));
	assert.ok(routes.edges.some(e => e.from === "副粉离心" && e.to === "副粉离心" && e.count === 2 && e.examples.includes("沥青铀矿")));
	const cards = dataFile("filters.txt").split(/\r?\n/);
	checkCard(cards, "副粉离心子网 · 工业离心机 1 号手动 GT 2718", [
		"饱和独居石稀土粉",
		"氧化铪-氧化锆混合物粉",
		"沥青铀矿",
		"氧化铈稀土氧化物粉",
		"深渊铁粉"
	]);
	const checklist = dataFile("retrofit.md");
	for (const token of ["饱和独居石稀土粉", "氧化铪-氧化锆混合物粉", "沥青铀矿", "氧化铈稀土氧化物粉", "深渊铁粉", "特种陶瓷粉", "674"]) {
		assert.ok(checklist.includes(token), `retrofit.md 缺少「${token}」`);
	}

	// 5. buildUnitGraph 副粉离心主网回流展开校验（无直连/无本机弯管、单条无标签 interface 线）
	const centModel = buildUnitGraph(db, graphs.副粉离心, "副粉离心");
	const machine = "副粉离心-工业离心机-1号";
	const machineNode = centModel.nodes.find(n => n.id === machine);
	assert.ok(machineNode && !machineNode.loops?.length, "沥青铀矿回流经分拣主网，不应生成本机回流弯管");
	const fromInterface = centModel.edges.filter(e => e.src === "interface" && e.kind === "item");
	assert.equal(fromInterface.length, 1);
	assert.deepEqual([fromInterface[0].dst, fromInterface[0].label], [machine, ""]);
	assert.ok(fromInterface[0].detail.includes("沥青铀矿"));
	const inboundHub = centModel.edges.find(e => e.src === `in:${hub}` && e.dst === "interface" && e.kind === "item");
	const outboundHub = centModel.edges.find(e => e.src === machine && e.dst === `out:${hub}` && e.kind === "item");
	assert.ok(inboundHub?.detail.includes("沥青铀矿"), "副粉离心子图缺少 in:分拣主网 → interface 的沥青铀矿回流");
	assert.ok(outboundHub?.detail.includes("沥青铀矿"), "副粉离心子图缺少机 → out:分拣主网 的沥青铀矿回流");
	const centLayout = layoutGraph(centModel);
	assert.ok(centLayout.edges.every(e => e.src !== e.dst && e.kind !== "direct"));
});

test("油砂仅收粗油砂矿石；洗净锂云母入酸氢浸洗产氯化锂，粉碎稀土（I）走磨磨离，特殊处理双箱提铟，3 实物归仓", () => {
	// P0-2: 油砂仅收 ^rawOreOilsands$
	assert.equal(stages.油砂处理.rule, "^rawOreOilsands$");
	assert.deepEqual(matches("rawOreOilsands"), ["油砂处理"]);
	for (const blockTag of ["oreOilsands", "oreNetherrackOilsands", "oreEndstoneOilsands", "oreBlackgraniteOilsands"]) {
		assert.deepEqual(matches(blockTag), [], blockTag);
	}
	const rawOil = routes.items.find(m => m.tag === "rawOreOilsands");
	assert.equal(rawOil?.to, "油砂处理");
	assert.ok(rawOil.outputs.some(o => routes.items[o.item].id === "fluid:liquid_heavy_oil" && o.n === 2000));
	assert.deepEqual(
		routes.items.filter(m => m.to === "油砂处理").map(m => m.tag),
		["rawOreOilsands"]
	);
	const blockOils = routes.items.filter(m => m.tag && /^ore.*Oilsands$/.test(m.tag));
	for (const b of blockOils) assert.equal(b.to, "异常检查", b.tag);
	assert.equal(routes.stats.matches.油砂处理, 1);
	assert.equal(routes.stats.recipes, 12348);
	const oilPipeRows = dataFile("fluid-pipes.csv")
		.split(/\r?\n/)
		.filter(row => row.includes("油砂处理-工业离心机-1号"));
	assert.equal(oilPipeRows.length, 1);
	assert.ok(oilPipeRows[0].includes("liquid_heavy_oil,2000"));

	// 酸氢浸洗 + 垃圾桶（10 粉 + 虚恩全系）+ 脱水（真空干燥炉模式 1，9 粉）+ 电解（30 粉）+ 深渊铁/钚-239/12 种稀土世界磨磨离
	assert.equal(Object.keys(stages).length, 18);
	assert.ok(!stages.洗净矿专存 && !stages.氟石氢洗 && Boolean(stages.垃圾桶) && Boolean(stages.脱水));
	assert.equal(
		stages.垃圾桶.rule,
		"^dust(?:AgarditeNd|BariteRa|CryoliteF|DemicheleiteBr|FluoriteF|Hibonite|Ilmenite|LanthaniteCe|Nichromite|Rutile)$|^.*Runite$"
	);
	assert.equal(stages.脱水.rule, "^dust(?:Cerite|Fluorcaphite|Gadolinite(?:Ce|Y)|Irarsite|Lepersonnite|Polycrase|Zimbabweite|Zirkelite)$");
	assert.equal(
		stages[acidBath].rule,
		"^crushed(?:FluoriteF)$|^crushedPurified(?:Lepidolite)$|^(?:dustUraniumFiltrate|dustBastnasiteRareEarthOxides)$"
	);
	assert.equal(stages.特殊处理.rule, "^crushedPurified(?:Galena|Sphalerite)$");
	assert.deepEqual(stages.特殊处理.samples, []);
	assert.deepEqual(matches("crushedFluoriteF"), [acidBath]);
	assert.deepEqual(matches("crushedPurifiedLepidolite"), [acidBath]);
	assert.deepEqual(matches("dustUraniumFiltrate"), [acidBath]);
	assert.deepEqual(matches("dustBastnasiteRareEarthOxides"), [acidBath]);
	assert.deepEqual(matches("crushedIron"), ["过硫酸钠浸洗"]);
	assert.deepEqual(matches("crushedPurifiedNickel"), ["末段粉碎"]);
	assert.deepEqual(matches("crushedPurifiedTin"), ["筛矿"]);
	assert.deepEqual(matches("crushedPurifiedCassiterite"), ["筛矿"]);
	assert.deepEqual(matches("crushedPurifiedCassiteriteSand"), ["热力离心"]);
	assert.deepEqual(matches("gemQuartzite"), ["末段粉碎"]);
	for (const amTag of ["gemAmethyst", "gemChippedAmethyst", "gemFlawedAmethyst", "gemFlawlessAmethyst", "gemExquisiteAmethyst"]) {
		assert.deepEqual(matches(amTag), ["末段粉碎"], amTag);
	}
	for (const trashTag of [
		"dustRutile",
		"dustIlmenite",
		"dustAgarditeNd",
		"dustDemicheleiteBr",
		"dustHibonite",
		"dustCryoliteF",
		"dustNichromite",
		"dustLanthaniteCe",
		"dustFluoriteF",
		"dustBariteRa",
		"rawOreRunite",
		"oreRunite",
		"crushedRunite",
		"dustRunite",
		"ingotRunite",
		"nuggetRunite"
	]) {
		assert.deepEqual(matches(trashTag), ["垃圾桶"], trashTag);
	}
	for (const mcTag of [
		"crushedDeepIron",
		"crushedPlutonium",
		"crushedRareEarthI",
		"crushedRareEarthIII",
		"crushedCerite",
		"crushedXenotime",
		"crushedHibonite",
		"crushedZirconolite",
		"crushedGadoliniteCe",
		"crushedLafossaite",
		"crushedHoneaite",
		"crushedMiessiite",
		"crushedFluorcaphite",
		"crushedGadoliniteY",
		"crushedAlburnite",
		"crushedLepersonnite"
	]) {
		assert.deepEqual(matches(mcTag), ["末段粉碎"], mcTag);
	}
	for (const dehydTag of [
		"dustCerite",
		"dustZirkelite",
		"dustIrarsite",
		"dustGadoliniteCe",
		"dustZimbabweite",
		"dustFluorcaphite",
		"dustGadoliniteY",
		"dustLepersonnite",
		"dustPolycrase"
	]) {
		assert.deepEqual(matches(dehydTag), ["脱水"], dehydTag);
	}
	for (const electroTag of [
		"dustBarite",
		"dustAgarditeY",
		"dustAgarditeLa",
		"dustAgarditeCd",
		"dustKashinite",
		"dustXenotime",
		"dustLafossaite",
		"dustFlorencite",
		"dustCrocoite",
		"dustYttrialite",
		"dustZirconolite",
		"dustZircon",
		"dustHoneaite",
		"dustMiessiite",
		"dustSamarskiteY",
		"dustSamarskiteYb",
		"dustPerroudite",
		"dustAlburnite",
		"dustYttrocerite",
		"dustLanthaniteLa",
		"dustLautarite"
	]) {
		assert.deepEqual(matches(electroTag), ["电解"], electroTag);
	}
	assert.deepEqual(matches("crushedRareEarthII"), ["蒸馏水洗"]);
	assert.deepEqual(matches("crushedPurifiedGalena"), ["特殊处理"]);
	assert.deepEqual(matches("crushedPurifiedSphalerite"), ["特殊处理"]);
	assert.equal(routes.stats.matches[acidBath], 4);
	assert.equal(routes.stats.matches.氟碳镧铈矿处理, 5);
	assert.equal(routes.stats.matches.蒸馏水洗, 306);
	assert.equal(routes.stats.matches.过硫酸钠浸洗, 6);
	assert.equal(routes.stats.matches.热力离心, 269);
	assert.equal(routes.stats.matches.筛矿, 57);
	assert.equal(routes.stats.matches.末段粉碎, 358);
	assert.equal(routes.stats.matches.垃圾桶, 27);
	assert.equal(routes.stats.matches.特殊处理, 2);
	assert.equal(routes.stats.matches.电解, 30);
	assert.equal(routes.stats.matches.脱水, 9);
	assert.equal(stages.特殊处理.network.mainChannels, 3);
	for (const token of ["2 只独立锁定超级箱/量子箱", "ME标准发信器", "严禁回灌主网", "6 频道"]) {
		assert.ok(stages.特殊处理.network.note.includes(token), token);
	}
	assert.equal(stages[stock].network.mainChannels, 3);
	assert.equal(stages[stock].method, "矿典正则匹配 + 3 件实物白名单");
	const heeIds = ["HardcoreEnderExpansion:end_powder:0", "HardcoreEnderExpansion:igneous_rock:0", "HardcoreEnderExpansion:stardust:0"];
	assert.deepEqual(stages[stock].samples, [
		"末影粉末（HardcoreEnderExpansion:end_powder:0）",
		"火成岩（HardcoreEnderExpansion:igneous_rock:0）",
		"星尘（HardcoreEnderExpansion:stardust:0）"
	]);
	const crushToStock = tr.bulk.find(e => e.source === "初段粉碎" && e.target === stock);
	assert.equal(crushToStock?.items.length, 288);
	for (const id of heeIds) {
		const idx = items.get(id);
		assert.equal(routes.items[idx]?.to, stock, id);
		assert.ok(crushToStock.items.includes(idx), id);
	}
	assert.ok(!tr.bulk.some(e => e.source === "初段粉碎" && e.target === "特殊处理"));
	const washToAcid = tr.bulk.find(e => e.source === "蒸馏水洗" && e.target === acidBath);
	assert.deepEqual(
		washToAcid?.items.map(i => routes.items[i].tag),
		["crushedPurifiedLepidolite"]
	);
	const crushToFinal = tr.bulk.find(e => e.source === "初段粉碎" && e.target === "末段粉碎");
	assert.equal(crushToFinal?.items.length, 18);
	for (const tag of [
		"crushedRareEarthI",
		"crushedRareEarthIII",
		"crushedDeepIron",
		"crushedPlutonium",
		"crushedCerite",
		"gemAmethyst",
		"gemQuartzite"
	]) {
		assert.ok(
			crushToFinal.items.some(i => routes.items[i].tag === tag),
			tag
		);
	}
	const pathOf = tag => routes.raw.find(r => r.tag === tag).path.filter(p => p !== hub);
	assert.deepEqual(pathOf("rawOreGalena"), ["初段粉碎", "蒸馏水洗", "特殊处理", "电解", stock]);
	assert.deepEqual(pathOf("rawOreSphalerite"), ["初段粉碎", "蒸馏水洗", "特殊处理", "电解", stock]);
	assert.deepEqual(pathOf("rawOreLepidolite"), ["初段粉碎", "蒸馏水洗", acidBath, stock]);
	assert.deepEqual(pathOf("rawOreRareEarthI"), ["初段粉碎", "末段粉碎", "副粉离心", stock]);
	assert.deepEqual(pathOf("rawOreRareEarthII"), ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", stock]);
	assert.deepEqual(pathOf("rawOreRareEarthIII"), ["初段粉碎", "末段粉碎", "副粉离心", stock]);
	assert.deepEqual(pathOf("rawOreFluoriteF"), ["初段粉碎", acidBath, "热力离心", "末段粉碎", "垃圾桶"]);
	assert.deepEqual(pathOf("rawOreRunite"), ["垃圾桶"]);
	assert.deepEqual(pathOf("rawOreCerite"), ["初段粉碎", "末段粉碎", "副粉离心", "脱水", stock]);
	assert.deepEqual(pathOf("rawOreFluorcaphite"), ["初段粉碎", "末段粉碎", "副粉离心", "脱水", stock]);
	assert.deepEqual(pathOf("rawOreXenotime"), ["初段粉碎", "末段粉碎", "副粉离心", "电解", stock]);
	assert.deepEqual(pathOf("rawOreHibonite"), ["初段粉碎", "末段粉碎", "副粉离心", "垃圾桶"]);
	assert.deepEqual(pathOf("rawOreAgarditeCd"), ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", "电解", stock]);
	assert.deepEqual(pathOf("rawOreIron"), ["初段粉碎", "过硫酸钠浸洗", "热力离心", "末段粉碎", stock]);
	assert.deepEqual(pathOf("rawOreNickel"), ["初段粉碎", "蒸馏水洗", "末段粉碎", "副粉离心", stock]);
	assert.deepEqual(pathOf("rawOreTin"), ["初段粉碎", "蒸馏水洗", "筛矿", stock]);
	assert.deepEqual(pathOf("rawOreCassiterite"), ["初段粉碎", "蒸馏水洗", "筛矿", stock]);
	assert.deepEqual(pathOf("rawOreCassiteriteSand"), ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", stock]);
	assert.deepEqual(pathOf("rawOreQuartzite"), ["初段粉碎", "过硫酸钠浸洗", "筛矿", "末段粉碎", stock]);
	assert.deepEqual(pathOf("rawOreAmethyst"), ["初段粉碎", "蒸馏水洗", "筛矿", "末段粉碎", stock]);
	assert.deepEqual(pathOf("rawOreRutile"), ["初段粉碎", "蒸馏水洗", "热力离心", "末段粉碎", "垃圾桶"]);

	// 产量核验：锂云母、稀土 I/III、石英岩、紫水晶、铁、镍、锡
	const rawLep = routes.raw.find(r => r.tag === "rawOreLepidolite");
	const lepYield = new Map(calculateOreYield(routes, rawLep.item, 100).map(y => [y.name, y.qty]));
	assert.equal(lepYield.get("氯化锂粉"), 480);
	assert.equal(lepYield.get("冰晶石粉"), 640);
	assert.equal(lepYield.get("岩盐"), 160);
	const rawRe1 = routes.raw.find(r => r.tag === "rawOreRareEarthI");
	const re1Yield = new Map(calculateOreYield(routes, rawRe1.item, 100).map(y => [y.name, y.qty]));
	assert.equal(re1Yield.get("稀土（I）粉"), 200);
	assert.equal(Math.round(re1Yield.get("钇粉") * 100) / 100, 22.22);
	const rawRe3 = routes.raw.find(r => r.tag === "rawOreRareEarthIII");
	const re3Yield = new Map(calculateOreYield(routes, rawRe3.item, 100).map(y => [y.name, y.qty]));
	assert.equal(re3Yield.get("稀土（III）粉"), 200);
	assert.equal(Math.round(re3Yield.get("铒粉") * 100) / 100, 22.22);
	assert.equal(re3Yield.get("富铈混合物粉"), 50);
	assert.equal(re3Yield.get("石头粉"), 50);
	const rawQz = routes.raw.find(r => r.tag === "rawOreQuartzite");
	const qzYield = new Map(calculateOreYield(routes, rawQz.item, 100).map(y => [y.name, y.qty]));
	assert.ok(!qzYield.has("石英岩") && qzYield.get("石英岩粉") === 260);
	const rawAm = routes.raw.find(r => r.tag === "rawOreAmethyst");
	const amYield = new Map(calculateOreYield(routes, rawAm.item, 100).map(y => [y.name, y.qty]));
	assert.ok(!amYield.has("紫水晶") && Math.round(amYield.get("紫水晶粉") * 100) / 100 === 259.22 && amYield.get("小堆紫水晶粉") === 112);
	const rawFe = routes.raw.find(r => r.tag === "rawOreIron");
	const feYield = new Map(calculateOreYield(routes, rawFe.item, 100).map(y => [y.name, y.qty]));
	assert.equal(feYield.get("铁粉"), 200);
	assert.equal(feYield.get("镍粉"), 145);
	const rawNi = routes.raw.find(r => r.tag === "rawOreNickel");
	const niYield = new Map(calculateOreYield(routes, rawNi.item, 100).map(y => [y.name, y.qty]));
	assert.equal(niYield.get("镍粉"), 200);
	assert.equal(Math.round(niYield.get("铂金属粉") * 100) / 100, 84.44);
	const rawSn = routes.raw.find(r => r.tag === "rawOreTin");
	const snYield = new Map(calculateOreYield(routes, rawSn.item, 100).map(y => [y.name, y.qty]));
	assert.equal(snYield.get("锡粉"), 200);
	assert.equal(snYield.get("锆粉"), 70);
	const rawCas = routes.raw.find(r => r.tag === "rawOreCassiterite");
	const casYield = new Map(calculateOreYield(routes, rawCas.item, 100).map(y => [y.name, y.qty]));
	assert.equal(casYield.get("锡石粉"), 400);
	assert.equal(casYield.get("锆粉"), 140);
	assert.equal(Math.round(casYield.get("锡粉") * 100) / 100, 71.68);

	const cards = dataFile("filters.txt");
	for (const token of [
		"酸氢浸洗  ·  矿典正则匹配",
		"脱水  ·  矿典正则匹配",
		"脱水子网 · 真空干燥炉 1 号手动 GT 2718",
		"特殊处理子网 · 双箱隔离",
		"成品归仓 · 第 2 只主网只写存储总线",
		"crushedPurified(?:Lepidolite)",
		"RareEarth(?:I|III)"
	]) {
		assert.ok(cards.includes(token), token);
	}
	const overview = load("overview");
	const acidCard = overview.components.find(c => c.id === "acidbath");
	const specialCard = overview.components.find(c => c.id === "special");
	assert.ok(acidCard?.label === acidBath && acidCard.sublabel.includes("锂云母"));
	assert.ok(specialCard?.sublabel.includes("双箱隔离") && specialCard.sublabel.includes("提铟"));
});

test("能源仓、流体仓、10∶1 溶解联锁、HF 缓冲、外供归属与页面深链准确一致", () => {
	// P0-7: 铕精炼能源仓下限与 2× LuV 警告
	assert.equal(steps.get("mono:38499").setup.eut, 8400);
	assert.ok(steps.get("mono:38499").setup.minEnergy.includes("1× LuV 或 2× IV"));
	assert.equal(steps.get("mono:23129").setup.eut, 33000);
	assert.ok(steps.get("mono:23129").setup.minEnergy.includes("1× LuV 或 2× IV"));
	assert.ok(steps.get("mono:23129").setup.recEnergy.includes("勿装 2× LuV"));

	// P0-8: 提铟大化反 1/2 号流体仓 ≥ HV(64k) / EV(128k)
	assert.ok(steps.get("indium:39083").setup.fluidHatches.includes("HV(64k)"));
	assert.ok(steps.get("indium:39083").setup.fluidHatches.includes("EV(128k)"));
	assert.ok(steps.get("indium:39212").setup.fluidHatches.includes("EV(128k)"));

	// P1-1: 两条稀土线溶解罐 10∶1 三仓精确升数联锁（严禁设备活跃探测覆盖板）
	const monoDissolve = steps.get("mono:26094").setup;
	assert.ok(
		monoDissolve.fluidHatches.includes("EV(128k)+MV(32k)") &&
			monoDissolve.fluidHatches.includes("LV(16k)") &&
			monoDissolve.fluidHatches.includes("EV(128k)")
	);
	assert.ok(
		monoDissolve.note.includes("128000/32000/16000") &&
			monoDissolve.note.includes("硫酸独居石粉 ≥128") &&
			monoDissolve.note.includes("勿接设备活跃探测覆盖板")
	);
	const bastDissolve = steps.get("bast:26095").setup;
	assert.equal(bastDissolve.eut, 1920);
	assert.equal(bastDissolve.minEnergy, "1× EV");
	assert.ok(bastDissolve.fluidHatches.includes("HV(64k)+LV(16k)") && bastDissolve.fluidHatches.includes("ULV(8k)"));
	assert.ok(
		bastDissolve.note.includes("64000/16000/8000") &&
			bastDissolve.note.includes("外部网络常供直拉") &&
			bastDissolve.note.includes("勿接设备活跃探测覆盖板") &&
			!bastDissolve.note.includes("128,000 L")
	);

	// P1-3: 氟碳镧铈 HF 缓冲罐 ≥64k / 32k 仅门控供液管/泵（严禁门控电解-2号控制器）；化学脱水机 III 水直排流体回收
	const hfNote = steps.get("bast:23228").setup.note;
	for (const token of ["64,000 L", "32,000 L", "仅门控", "严禁门控电解-2号控制器"]) assert.ok(hfNote.includes(token), token);
	const dehydratorNote = steps.get("bast:57391").setup.note;
	for (const token of ["256", "直排流体回收", "不再回送溶解罐", "GT 815", "GT 814"]) assert.ok(dehydratorNote.includes(token), token);
	assert.ok(!dehydratorNote.includes("128,000 L"));

	// P1-9: 氢氟酸 L21293 与氢氯酸（锂云母 + 氟碳 L21294）外供归属物理宿主酸氢浸洗，以及 ps.net 规范中文键
	const hf21293 = db.supply.edges.find(e => e.id === "fluid:hydrofluoricacid_gt5u" && e.line === 21293);
	assert.equal(hf21293?.to, acidBath);
	assert.equal(hf21293?.target, `${acidBath}/氢氟酸浸洗`);
	const hclBath = db.supply.edges.find(e => e.id === "fluid:hydrochloricacid_gt5u" && e.to === acidBath && e.target === acidBath);
	assert.equal(hclBath?.qty, 1000);
	const hclBast = db.supply.edges.find(e => e.id === "fluid:hydrochloricacid_gt5u" && e.line === 21294);
	assert.equal(hclBast?.to, acidBath);
	assert.equal(hclBast?.qty, 500);
	assert.equal(hclBast?.target, `${acidBath}/盐酸浸洗`);
	assert.ok(
		dataFile("supply.csv")
			.split(/\r?\n/)
			.some(row => row.startsWith(`氢氟酸,液体,常供,${acidBath},`) && row.includes(`${acidBath}/氢氟酸浸洗`))
	);
	assert.ok(
		dataFile("supply.csv")
			.split(/\r?\n/)
			.some(row => row.startsWith(`氢氯酸,液体,常供,${acidBath},`))
	);
	assert.deepEqual(db.ps.net, { 水: 6000, 硫粉: 2, 氢氧化钠粉: 6, 氢: 14000, 氧: 6000 });

	// P1-10: overview.json / overview.html 同步
	const overview = load("overview");
	const overviewHtml = dataFile("overview.html");
	assert.ok(overview.components.find(c => c.id === "branch")?.sublabel.includes("稀土双独立子网"));
	assert.ok(overview.components.find(c => c.id === "dissolve")?.sublabel.includes("10∶1 联锁"));
	for (const token of ["酸氢浸洗", "双箱隔离", "稀土双独立子网", "10∶1 联锁"]) assert.ok(overviewHtml.includes(token), token);

	// 借用工序深链指向物理宿主与页面交互守卫
	assert.equal(deviceUrl(db, "mono:21293"), `unit/${acidBath}/工序/mono:21293`);
	assert.equal(endpointUrl(db, "mono:21293"), `unit/${acidBath}/工序/mono:21293`);
	assert.equal(endpointUrl(db, "制药储氢罐"), "");
	assert.equal(endpointUrl(db, "特殊处理"), "unit/特殊处理");

	const bpSource = readFileSync(new URL("../src/components/works/luv-ae/BlueprintGraph.svelte", import.meta.url), "utf8");
	const explorerSource = readFileSync(new URL("../src/components/works/luv-ae/LuvAeExplorer.svelte", import.meta.url), "utf8");
	const inspectorSource = readFileSync(new URL("../src/components/works/luv-ae/GraphInspector.svelte", import.meta.url), "utf8");
	assert.ok(bpSource.includes("isSplitWire"));
	assert.ok(explorerSource.includes("pick.node.id === currentUnit") && !explorerSource.includes('pick.node.id === "interface"'));
	assert.ok(inspectorSource.includes('node.id === "interface"'));
	assert.match(inspectorSource, /#cards\/\$\{interfaceStage\}/);
	for (const realItem of ["氟化钐精粉", "钙粉", "氮化钐-铽混合物粉", "铜粉", "草酸铈粉", "碳粉"]) {
		assert.ok(inspectorSource.includes(realItem), `GraphInspector.svelte 缺少氟碳镧铈合料机输入 ${realItem}`);
	}
	for (const fakeItem of ["氟化钐沉淀粉", "氟化钆粉", "硫酸铽", "酸洗硫酸钐粉", "氯化钬", "氯化钐"]) {
		assert.ok(!inspectorSource.includes(fakeItem), `GraphInspector.svelte 残留失实物料名 ${fakeItem}`);
	}
});

test("全部配方流体的 ID、客户端译名和对应管道的单批用量一致", () => {
	const fluids = new Map();
	const pipes = all.filter(e => e.fluid);
	const verify = ({ id, name }) => {
		if (!id.startsWith("fluid:")) return;
		if (fluids.has(id)) assert.equal(name, fluids.get(id), id);
		fluids.set(id, name);
	};
	for (const item of [...routes.items, ...pipes, ...db.supply.materials, ...db.supply.edges]) verify(item);
	for (const [ref, step] of steps) {
		for (const [side, key, amount] of [
			["inputs", "dst", "demand"],
			["outputs", "src", "qty"]
		]) {
			for (const m of step[side].filter(x => x.fluid)) {
				verify(m);
				const endpoints = pipes.filter(e => e[key] === ref && e.id === m.id);
				assert.ok(endpoints.length > 0, `${ref} ${m.name}`);
				for (const e of endpoints) assert.equal(e[amount], m.qty, `${ref} ${m.name}`);
			}
		}
	}
	for (const e of pipes) {
		assert.equal(e.via, "独立管道");
		if (steps.has(e.src))
			assert.ok(
				steps.get(e.src).outputs.some(m => m.id === e.id),
				e.src
			);
		if (steps.has(e.dst))
			assert.ok(
				steps.get(e.dst).inputs.some(m => m.id === e.id),
				e.dst
			);
	}
	// GTNH 2.9.0 zh_CN, FluidStack.getLocalizedName() sorted by registry ID.
	assert.equal(fluids.size, 48);
	const digest = createHash("sha256");
	for (const id of [...fluids.keys()].sort()) digest.update(`${id}\t${fluids.get(id)}\n`);
	assert.equal(digest.digest("hex"), "78722130337298c48ba4843cdc0e752fb97a6114af23479796f51dec24fe6911");
	const helium = items.get("fluid:helium-3");
	assert.ok(routes.items[items.get(gt(3808))].outputs.some(o => o.item === helium && o.n === 100 && o.tank === "氦-3"));
	assert.ok(tr.bulk.some(e => e.source === "副粉离心" && e.via === "独立管道" && e.items.includes(helium)));
});

test("独居石搅拌机分三批，水共管，浓缩液和丙酮分管，两个出液口分流", () => {
	const stage = "独居石处理";
	const machine = "独居石处理-工业搅拌机-1号";
	const model = buildUnitGraph(db, graphs[stage], stage);
	const flow = model.edges.filter(e => e.kind === "pipe");
	const incoming = flow.filter(e => e.dst === machine);
	const outgoing = flow.filter(e => e.src === machine);
	assert.deepEqual(incoming.map(e => e.label).sort(), ["水", "浓缩氮化独居石稀土溶液", "丙酮"].sort());
	assert.deepEqual(outgoing.map(e => e.label).sort(), ["稀释硫酸独居石溶液", "硝酸独居石浸出混合物"].sort());
	assert.match(incoming.find(e => e.label === "水").detail, /水溶稀释.*6,000 L[\s\S]*加水混合.*1,000 L/);
	for (const [line, inputs] of [
		[
			39885,
			[
				[bw(11019), 1],
				["fluid:water", 6000]
			]
		],
		[
			39975,
			[
				["fluid:water", 1000],
				["fluid:nitrogenated monazite rare earth concentrate", 1000]
			]
		],
		[
			39688,
			[
				[gt(2817), 1],
				[bw(11032), 1],
				["fluid:acetone", 1000]
			]
		]
	]) {
		const key = `mono:${line}`;
		const step = steps.get(key);
		assert.equal(tr.nodes[key].device, machine);
		assert.deepEqual(
			step.inputs.map(x => [x.id, x.qty]),
			inputs
		);
		assert.equal(step.setup.circuit, null);
	}
	const home = buildHomeGraph(db, graphs.home);
	const pipe = home.edges.find(e => e.src === stage && e.dst === "筛矿" && e.kind === "pipe");
	assert.ok(pipe.label.includes("独居石"));
	assert.ok(!pipe.label.includes("氟碳"));
	assert.ok(home.edges.some(e => e.src === "副粉离心" && e.dst === "流体回收" && e.label.includes("氦-3")));
});

test("独立管道按设备、工序和流体逐端核验，跨环节两端都能查到同一用量", () => {
	const models = new Map(Object.keys(stages).map(k => [k, buildUnitGraph(db, graphs[k], k)]));
	for (const flow of all.filter(e => e.fluid)) {
		const src = tr.nodes[flow.src];
		const dst = tr.nodes[flow.dst];
		for (const stage of new Set([flow.source, flow.target])) {
			const graph = models.get(stage);
			if (!graph) continue;
			const from = (stage === flow.source ? "" : "in:") + (src?.device ?? flow.src);
			const to = (stage === flow.target ? "" : "out:") + (dst?.device ?? flow.dst);
			const candidates =
				from === to
					? graph.nodes.find(n => n.id === from).loops
					: graph.edges.filter(e => e.src === from && (e.dst === to || e.dst.startsWith(`${to}-`)));
			const pipes = candidates.filter(e => e.kind === "pipe" && e.label === flow.name);
			const key = `${stage} · ${from} → ${to} · ${flow.name}`;
			assert.equal(pipes.length, 1, key);
			const quantities = [flow.qty, flow.demand].filter(Boolean).map(n => `${n.toLocaleString("en-US")} L`);
			const required = [src?.task, dst?.task, ...quantities].filter(Boolean);
			assert.ok(
				pipes[0].detail.split("\n").some(row => required.every(token => row.includes(token))),
				key
			);
		}
	}
});

test("同机的每种实际回流各画一条可选的有向线，子网中转的粉不走流体回路", () => {
	const stage = "独居石处理";
	const model = buildUnitGraph(db, graphs[stage], stage);
	const drawn = layoutGraph(model);
	const links = graphEdgesWithLoops(model);
	assert.equal(drawn.edges.length, links.length);
	const loops = drawn.edges.filter(e => e.src === e.dst);
	const expected = tr.edges.filter(e => e.fluid && e.source === stage && tr.nodes[e.src] && tr.nodes[e.src].device === tr.nodes[e.dst]?.device);
	assert.equal(expected.length, 4);
	assert.equal(loops.length, expected.length);
	for (const e of expected) {
		const loop = loops.find(l => l.src === tr.nodes[e.src].device && l.label === e.name);
		assert.equal(loop.kind, "pipe");
		assert.equal(loop.heads.length, 1);
		assert.ok(loop.bend?.w > 0 && loop.bend.h > 0);
		assert.equal(links[loop.index].detail, loop.detail);
		for (const part of [tr.nodes[e.src].task, tr.nodes[e.dst].task, e.qty.toLocaleString("en-US"), e.demand.toLocaleString("en-US")])
			assert.ok(loop.detail.includes(part), part);
		for (const other of loops) {
			if (loop === other) continue;
			const a = loop.bend,
				b = other.bend;
			assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
		}
	}
	const nitrate = loops.find(e => e.label === "硝酸铵溶液");
	assert.equal(nitrate.src, "独居石处理-大型化学反应釜-1号");
	assert.ok(drawn.edges.some(e => e.src === nitrate.src && e.dst !== e.src && e.label === nitrate.label && e.detail.includes("320 L")));

	// 氟碳镧铈矿大化反-1号自回流：氢氟酸（2 路合并）+ 氟硅酸（1 路）= 2 条本机流体回流弯管
	const bastStage = "氟碳镧铈矿处理";
	const bastDrawn = layoutGraph(buildUnitGraph(db, graphs[bastStage], bastStage));
	const bastLoops = bastDrawn.edges.filter(e => e.src === e.dst);
	assert.deepEqual(bastLoops.map(e => e.label).sort(), ["氢氟酸", "氟硅酸"].sort());
	for (const loop of bastLoops) {
		assert.equal(loop.src, "氟碳镧铈矿处理-大型化学反应釜-1号");
		assert.equal(loop.kind, "pipe");
	}
});

test("多电路共机按染色总线或输入分离分组，控制器电路对所有组共享", () => {
	const plans = Object.values(stages).flatMap(stage => stage.network.reactors ?? []);
	assert.equal(plans.length, 4);
	const [first, second, bastMixer, bastLcr1] = plans;
	assert.equal(first.device, tr.nodes["mono:38480"].device);
	assert.equal(first.controller, null);
	assert.equal(second.controller, 1);
	assert.equal(second.device, tr.nodes["mono:38498"].device);
	assert.equal(bastMixer.device, tr.nodes["bast:39742"].device);
	assert.equal(bastMixer.controller, null);
	assert.deepEqual(
		bastMixer.groups.map(g => [g.paint, g.circuit]),
		[
			["无色", 6],
			["无色", 7]
		]
	);
	assert.equal(bastLcr1.device, tr.nodes["bast:38500"].device);
	assert.equal(bastLcr1.controller, 1);
	const [red, blue, shared] = first.groups;
	assert.deepEqual(
		first.groups.map(g => [g.paint, g.circuit]),
		[
			["红色", 14],
			["蓝色", 12],
			["无色", undefined]
		]
	);
	assert.deepEqual(red.items, ["干燥浓缩独居石稀土粉"]);
	assert.match(red.bus, /2718/);
	assert.match(blue.bus, /GT 70$/);
	assert.deepEqual(blue.items, []);
	assert.deepEqual(shared.fluids, ["硝酸"]);
	const devices = Map.groupBy([...steps.keys()], ref => tr.nodes[ref].device);
	for (const [id, keys] of devices) {
		const circuits = new Set(keys.map(k => steps.get(k).setup.circuit).filter(x => x != null));
		const plan = plans.find(p => p.device === id);
		if (circuits.size > 1) assert.ok(plan, id);
		if (!plan) continue;
		const groups = plan.groups.filter(g => g.bus);
		for (const key of keys) {
			const s = steps.get(key);
			const [owner, ...extra] = groups.filter(g => g.tasks.includes(s.line));
			assert.ok(owner && !extra.length, key);
			assert.ok(!formatCircuit(s.setup).includes("留空"));
			const ports = plan.groups.filter(g => g.paint === owner.paint || g.paint === "无色");
			const allowed = new Set(ports.flatMap(g => [...g.fluids, ...(g.items ?? [])]));
			for (const input of s.inputs) assert.ok(allowed.has(input.name), input.name);
			if (s.setup.circuit != null) assert.equal(owner.circuit ?? plan.controller, s.setup.circuit, key);
		}
	}
	assert.equal(second.groups.find(g => g.tasks.includes(38499)).optional, true);
	for (const name of ["monazite.csv", "process-settings.csv", "retrofit.md"]) {
		const text = dataFile(name);
		assert.doesNotMatch(text, /控制器[放保].{0,3}14|子网总线电路槽设 12/);
		assert.ok(text.includes("GT 70") && text.includes("红") && text.includes("蓝"));
	}
});

test("全站 14 台需编程电路设备指引完整，无大化反关闭输入分离误写，铀滤渣粉与氟碳盐酸浸洗共驻酸氢浸洗", () => {
	// 0. 精确统计全站需编程电路设备数量为 14 台
	const circuitDevices = new Set([...steps.entries()].filter(([, step]) => step.setup?.circuit != null).map(([ref]) => tr.nodes[ref].device));
	assert.equal(circuitDevices.size, 14);

	// 1. 独居石处理-大型化学反应釜-2号 01 号电路（子网 2718 虚拟槽 / 控制器实体电路二选一）
	const r2 = stages.独居石处理.network.reactors[1];
	assert.equal(r2.device, "独居石处理-大型化学反应釜-2号");
	assert.equal(r2.controller, 1);
	assert.equal(r2.groups[0].circuit, 1);
	assert.ok(r2.notes[0].includes("01 号") && r2.notes[0].includes("虚拟电路格") && r2.notes[0].includes("实体编程电路"));
	for (const ref of ["mono:39533", "mono:38493"]) {
		const setup = steps.get(ref).setup;
		assert.equal(setup.circuit, 1, ref);
		assert.equal(setup.circuitHint, "01 号（子网 2718 虚拟 / 控制器实体）", ref);
		for (const token of ["01 号", "虚拟电路格", "实体", "二选一"]) assert.ok(setup.note.includes(token), `${ref}: ${token}`);
	}
	for (const ref of ["mono:38498", "mono:38499"]) {
		const setup = steps.get(ref).setup;
		assert.equal(setup.circuitHint, "无需另设 · 兼容 01 号", ref);
		assert.ok(setup.note.includes("无输入分离开关"), ref);
	}

	// 2. B 类单电路 GT 2718 工序（7 台 + 独居石大化反-2号 = 8 台）、A 类氟碳双电路搅拌机（1 台）与 C 类无输入总线工序（3 台多方块 + 1 台单方块）
	for (const [ref, circuit] of [
		["ps:39156", 7],
		["ps:39169", 9],
		["mono:26094", 9],
		["bast:24162", 1],
		["bast:38503", 1],
		["indium:39083", 8],
		["indium:39212", 9]
	]) {
		const setup = steps.get(ref).setup;
		assert.equal(setup.circuit, circuit, ref);
		assert.ok(setup.note.includes("虚拟电路格") && setup.note.includes("实体编程电路"), ref);
	}
	assert.equal(steps.get("bast:24161").setup.circuit, 1);
	assert.ok(steps.get("bast:24161").setup.note.includes("虚拟槽设 01 号") && steps.get("bast:24161").setup.note.includes("实体 01 号编程电路"));
	assert.equal(steps.get("bast:39742").setup.circuit, 6);
	assert.equal(steps.get("bast:40136").setup.circuit, 7);
	for (const ref of ["bast:39742", "bast:40136", "bast:39701"]) {
		assert.ok(steps.get(ref).setup.note.includes("开启输入分离"), ref);
	}
	for (const [ref, circuit] of [
		["ps:23053", 1],
		["bast:109674", 1],
		["bast:85878", 21]
	]) {
		const setup = steps.get(ref).setup;
		assert.equal(setup.circuit, circuit, ref);
		for (const token of ["纯流体无输入总线", "控制器物品格", "实体", "GT 70"]) assert.ok(setup.note.includes(token), `${ref}: ${token}`);
	}
	assert.equal(steps.get("bast:57391").setup.circuit, 8);
	assert.ok(steps.get("bast:57391").setup.note.includes("机身电路格放实体 08 号编程电路"));

	// 3. 禁止对大型化学反应釜误写“关闭输入分离”，同时保留工业高炉与独居石工业搅拌机关闭输入分离要求
	for (const [ref, step] of steps) {
		if (step.setup?.machine === "大型化学反应釜") {
			assert.doesNotMatch(step.setup.note ?? "", /关闭\s*`?输入分离/, ref);
			assert.doesNotMatch(step.setup.fluidHatches ?? "", /关闭\s*`?输入分离/, ref);
		}
	}
	for (const plan of Object.values(stages).flatMap(s => s.network.reactors ?? [])) {
		for (const note of plan.notes) assert.doesNotMatch(note, /关闭\s*`?输入分离/, plan.device);
	}
	for (const ref of ["mono:39885", "mono:24158", "mono:24159", "bast:24161", "bast:24162", "bast:24163"]) {
		assert.ok(steps.get(ref).setup.note.includes("关闭输入分离"), ref);
	}
	assert.ok(steps.get("bast:38506").setup.note.includes("无输入分离开关"));
	for (const csv of ["monazite.csv", "bastnasite.csv", "process-settings.csv"]) {
		for (const row of dataFile(csv).split(/\r?\n/)) {
			if (row.includes(",大型化学反应釜,")) assert.doesNotMatch(row, /关闭\s*`?输入分离/, `${csv}: ${row}`);
		}
	}
	const lcrWrongSep = /(?:大化反|大型化学反应釜)[^。\n；;"}\]]*关闭\s*`?输入分离/;
	const topologyAuthorText = JSON.stringify({
		stages: db.stages,
		mono: db.mono,
		bast: db.bast,
		ps: db.ps,
		indium: db.indium,
		supply: db.supply,
		transport: db.transport
	});
	assert.doesNotMatch(topologyAuthorText, lcrWrongSep, "topology.json");
	for (const name of ["monazite.csv", "bastnasite.csv", "process-settings.csv", "filters.txt", "retrofit.md"]) {
		assert.doesNotMatch(dataFile(name), lcrWrongSep, name);
	}
	const libDir = new URL("../src/lib/", import.meta.url);
	const compDir = new URL("../src/components/works/luv-ae/", import.meta.url);
	for (const [label, url] of [
		...readdirSync(libDir)
			.filter(file => file.startsWith("luv-ae") && file.endsWith(".ts"))
			.map(file => [`src/lib/${file}`, new URL(file, libDir)]),
		...readdirSync(compDir)
			.filter(file => file.endsWith(".svelte"))
			.map(file => [`src/components/works/luv-ae/${file}`, new URL(file, compDir)])
	]) {
		assert.doesNotMatch(readFileSync(url, "utf8"), lcrWrongSep, label);
	}

	// 4. retrofit.md 含 3.3 全站 14 台需编程电路设备速查表及全部 14 台设备
	const circuitSection = dataFile("retrofit.md").split("### 3.3 全站 14 台需编程电路设备速查表")[1]?.split("\n---")[0];
	assert.ok(circuitSection, "retrofit.md 缺少 3.3 全站 14 台需编程电路设备速查表");
	const tableRows = circuitSection.split(/\r?\n/).filter(row => /^\| [ABC] · /.test(row));
	assert.equal(tableRows.length, 14);
	for (const [stage, device, circuit] of [
		["独居石处理", "大型化学反应釜-1号", "`14` / `12`"],
		["氟碳镧铈矿处理", "工业搅拌机-1号", "`06` / `07`"],
		["过硫酸钠浸洗", "大型化学反应釜-1号", "07 号"],
		["过硫酸钠浸洗", "大型化学反应釜-2号", "09 号"],
		["特殊处理", "大型化学反应釜-1号", "08 号"],
		["特殊处理", "大型化学反应釜-2号", "09 号"],
		["独居石处理", "溶解罐-1号", "09 号"],
		["独居石处理", "大型化学反应釜-2号", "01 号"],
		["氟碳镧铈矿处理", "工业高炉-1号", "01 号"],
		["氟碳镧铈矿处理", "大型化学反应釜-1号", "01 号"],
		["过硫酸钠浸洗", "工业电解机-1号", "01 号"],
		["氟碳镧铈矿处理", "石油裂化机-1号", "01 号"],
		["氟碳镧铈矿处理", "埃克森美孚化工厂-1号", "21 号"],
		["氟碳镧铈矿处理", "化学脱水机 III-1号", "08 号"]
	]) {
		assert.ok(
			tableRows.some(row => row.includes(`\`${stage}\``) && row.includes(`\`${device}\``) && row.includes(circuit)),
			`${stage}-${device} (${circuit})`
		);
	}

	// 5. 铀滤渣粉与氟碳镧铈稀土氧化物粉过滤卡与路由均在酸氢浸洗
	assert.equal(
		stages[acidBath].rule,
		"^crushed(?:FluoriteF)$|^crushedPurified(?:Lepidolite)$|^(?:dustUraniumFiltrate|dustBastnasiteRareEarthOxides)$"
	);
	assert.deepEqual(matches("dustUraniumFiltrate"), [acidBath]);
	assert.deepEqual(matches("dustBastnasiteRareEarthOxides"), [acidBath]);
	assert.equal(tr.nodes["mono:21293"].host, acidBath);
	assert.equal(tr.nodes["mono:21293"].device, `${acidBath}-工业化学浸洗机-1号`);
	assert.equal(tr.nodes["bast:21294"].host, acidBath);
	assert.equal(tr.nodes["bast:21294"].device, `${acidBath}-工业化学浸洗机-1号`);
	assert.deepEqual(
		tr.edges.filter(e => e.id === bw(11039)).map(e => [e.src, e.dst, e.target, e.via]),
		[
			["mono:26148", "mono:21293", acidBath, "主网分拣"],
			["mono:26148", "mono:21293", acidBath, "主网分拣"]
		]
	);
});

test("全量数据、施工手册与前端源码无禁用旧译名、旧机器编号残留与笔误", () => {
	const banned = [
		"ME 工作台",
		"ME 电平发信器",
		"独居石硫酸盐粉",
		"独居石稀土沉积粉",
		"钐稀土精矿",
		"钐矿浓缩粉",
		"仅提取（READ）",
		"过硫酸钠浸洗机",
		"透明子网线",
		"。。",
		"ME 输出总线",
		"GT 626",
		"去漆",
		"矿典卡",
		"仅写",
		"沉积粉",
		"喷喷",
		"排除 17 种",
		"排除 18 种",
		"排除 19 种"
	];
	const oldMachines = ["GT 564", "GT 622", "进阶电磁离析机"];
	const retiredData = ["制药储氢罐", "汇水总罐", "供水总罐", "汇水罐", "余量回收", "专存按需取用", "三箱隔离", "洗净矿专存", "氟石氢洗"];
	const retiredUi = ["制药储氢罐", "汇水总罐", "供水总罐", "专存按需取用", "三箱隔离", "洗净矿专存"];

	const assertClean = (label, text, terms) => {
		for (const term of terms) {
			assert.ok(!text.includes(term), `${label} 不应包含禁用词「${term}」`);
		}
	};

	// 1. 施工手册：全文禁止所有旧译名/笔误；旧机器编号仅允许出现在迁移附录
	const retrofit = dataFile("retrofit.md");
	const appendixSplit = retrofit.split("\n## 附录 · 旧版产线增量迁移对照");
	assert.equal(appendixSplit.length, 2, "retrofit.md 应包含旧版产线增量迁移附录");
	assertClean("retrofit.md", retrofit, banned);
	assertClean("retrofit.md（正文）", appendixSplit[0], oldMachines);

	// 2. 其他 11 个公开文本/JSON/CSV 产物（严格禁止禁用词、旧机器编号与已退役结构术语）
	for (const name of [
		"filters.txt",
		"overview.json",
		"overview.html",
		"graphs.json",
		"routes.csv",
		"monazite.csv",
		"bastnasite.csv",
		"fluid-pipes.csv",
		"process-settings.csv",
		"transport.csv",
		"supply.csv"
	]) {
		assertClean(name, dataFile(name), [...banned, ...oldMachines, ...retiredData]);
	}

	// 3. item-names.csv 跳过第 2 列“原工序用名”，校验其余列
	const itemNamesWithoutLegacyCol = dataFile("item-names.csv")
		.split(/\r?\n/)
		.map(line => {
			const cols = line.split(",");
			return cols.length >= 2 ? [cols[0], ...cols.slice(2)].join(",") : line;
		})
		.join("\n");
	assertClean("item-names.csv（非旧名列）", itemNamesWithoutLegacyCol, [...banned, ...oldMachines]);

	// 4. topology.json 排除搜索旧名表 routes.aliases；结构化数据禁止 meta=564/622 与已退役结构术语
	const topologyAuthorText = JSON.stringify({
		stages: db.stages,
		mono: db.mono,
		bast: db.bast,
		ps: db.ps,
		indium: db.indium,
		supply: db.supply,
		transport: db.transport
	});
	assertClean("topology.json（正文结构）", topologyAuthorText, [...banned, ...oldMachines, ...retiredData]);
	for (const [ref, step] of steps) {
		assert.notEqual(step.setup?.meta, 564, ref);
		assert.notEqual(step.setup?.meta, 622, ref);
	}
	for (const [stage, info] of Object.entries(stages)) {
		assert.notEqual(info.setup?.meta, 564, stage);
		assert.notEqual(info.setup?.meta, 622, stage);
	}

	// 5. 前端全部 luv-ae 源码文件（含 3D 搭建教程）
	const libDir = new URL("../src/lib/", import.meta.url);
	const compDir = new URL("../src/components/works/luv-ae/", import.meta.url);
	const srcFiles = [
		...readdirSync(libDir)
			.filter(file => file.startsWith("luv-ae") && file.endsWith(".ts"))
			.sort()
			.map(file => [`src/lib/${file}`, new URL(file, libDir)]),
		...readdirSync(compDir)
			.sort()
			.map(file => [`src/components/works/luv-ae/${file}`, new URL(file, compDir)])
	];
	for (const [label, url] of srcFiles) {
		const retired = label.startsWith("src/components/") ? retiredData : retiredUi;
		assertClean(label, readFileSync(url, "utf8"), [...banned, ...oldMachines, ...retired]);
	}
});

test("全量重算结果、快照脚本与 GitHub Actions CI 门禁配置完备", () => {
	// 1. 独居石处理 -> 副产流体回收计入全部 5 种回收流体
	const monoFluidEdge = routes.edges.find(e => e.from === "独居石处理" && e.to === "副产流体回收");
	assert.equal(monoFluidEdge?.count, 5);
	assert.deepEqual([...monoFluidEdge.products].sort(), ["一氧化碳", "蒸汽", "氧", "氢", "氯"].sort());

	// 2. routes.csv 粗氟碳镧铈矿矿石摘要同步为直排流体回收，无过期回用表述
	const routesCsv = dataFile("routes.csv");
	assert.ok(!routesCsv.includes("稀释丙酮加热回用"));
	const bastStart = routesCsv.indexOf("粗氟碳镧铈矿矿石,rawOreBastnasite,");
	const bastEnd = routesCsv.indexOf("\n粗铝土矿矿石,", bastStart);
	assert.ok(bastStart >= 0 && bastEnd > bastStart);
	assert.ok(routesCsv.slice(bastStart, bastEnd).includes("稀释丙酮加热成丙酮直排流体回收"));

	// 3. 仓内重算脚本、GTNH 2.9.0 压缩快照、package.json 脚本与 deploy.yml verify 门禁齐全
	assert.ok(existsSync(new URL("../scripts/luv-ae-routes.mjs", import.meta.url)));
	assert.ok(existsSync(new URL("../scripts/data/luv-ae-gtnh-2.9.0.json.gz", import.meta.url)));
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	assert.equal(pkg.scripts["routes:check"], "node scripts/luv-ae-routes.mjs --check");
	assert.equal(pkg.scripts["routes:recompute"], "node scripts/luv-ae-routes.mjs --recompute");
	assert.equal(pkg.scripts.test, "node --test tests/luv-ae.test.mjs tests/luv-ae-guide.test.mjs");
	assert.equal(pkg.scripts.ci, "pnpm routes:check && pnpm lint:check && pnpm test && pnpm check");

	const workflow = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
	const [beforeDeploy, deployJob] = workflow.split("\n    build-and-deploy:");
	assert.ok(beforeDeploy.includes("\n    verify:") && deployJob);
	for (const cmd of ["pnpm routes:check", "pnpm lint:check", "pnpm test", "pnpm check"]) assert.ok(beforeDeploy.includes(cmd), cmd);
	assert.ok(deployJob.includes("needs: verify") && deployJob.includes("if: github.event_name != 'pull_request'"));
});

test("B2+ 全跨线精简架构核心回归锁（10 台本地设备、30 步、6 处跨线复用、主网 50 频道、CSV 行数与同步）", () => {
	// 1. 氟碳镧铈矿 30 道工序，彻底移除 bast:51493、bast:39321 与 5 道重复铈线工序
	assert.equal(db.bast.steps.length, 30);
	for (const removed of ["bast:51493", "bast:39321", "bast:38498", "bast:38493", "bast:24159", "bast:22997", "bast:39533"]) {
		assert.ok(!steps.has(removed) && !tr.nodes[removed], `B2+ 应已移除 ${removed}`);
	}
	assert.ok(steps.has("bast:57391"));

	// 2. 本地 10 台设备（8 多方块 + 2 单方块：GT 815、GT 625）
	const bastLocalNodes = Object.entries(tr.nodes).filter(([ref, node]) => ref.startsWith("bast:") && node.host === "氟碳镧铈矿处理");
	const bastLocalDevices = new Set(bastLocalNodes.map(([, node]) => node.device));
	assert.deepEqual(
		[...bastLocalDevices].sort(),
		[
			"氟碳镧铈矿处理-化学脱水机 III-1号",
			"氟碳镧铈矿处理-大型化学反应釜-1号",
			"氟碳镧铈矿处理-大型化学反应釜-2号",
			"氟碳镧铈矿处理-埃克森美孚化工厂-1号",
			"氟碳镧铈矿处理-工业搅拌机-1号",
			"氟碳镧铈矿处理-工业高炉-1号",
			"氟碳镧铈矿处理-工业高炉-2号",
			"氟碳镧铈矿处理-溶解罐-1号",
			"氟碳镧铈矿处理-石油裂化机-1号",
			"氟碳镧铈矿处理-进阶流体加热器 IV-1号"
		].sort()
	);
	assert.equal(bastLocalDevices.size, 10);

	// 3. 6 处跨线安全复用（5 处物理宿主借用 + 1 处二氧化铈并入独居石铈线）
	const crossHosts = new Map(
		Object.entries(tr.nodes)
			.filter(([ref, node]) => ref.startsWith("bast:") && node.host !== "氟碳镧铈矿处理")
			.map(([ref, node]) => [ref, node.device])
	);
	assert.equal(crossHosts.size, 11);
	assert.deepEqual(
		[...new Set(crossHosts.values())].sort(),
		["副粉离心-工业离心机-1号", "独居石处理-煮解池-1号", "电解-工业电解机-2号", "筛矿-工业筛选机-1号", "酸氢浸洗-工业化学浸洗机-1号"].sort()
	);
	assert.ok(
		tr.edges.some(e => e.src === "bast:84487" && e.dst === "mono:38498" && e.id === bw(11025) && e.via === "主网分拣"),
		"氟碳离心分铈产出的二氧化铈粉应经主网并入独居石大化反-2号"
	);

	// 4. 主网 53 频道总账（18 环节 50 频道 + 投料/补库/终端 3 频道）与关键矿典过滤卡精确匹配数
	const stageMainChannels = Object.values(stages).reduce((sum, s) => sum + (s.network.mainChannels ?? 0), 0);
	assert.equal(stageMainChannels + 3, 53);
	for (const [stage, expected] of [
		["氟碳镧铈矿处理", 5],
		[acidBath, 4],
		["过硫酸钠浸洗", 6],
		["筛矿", 57],
		["末段粉碎", 358],
		["副粉离心", 674],
		["电解", 30],
		["脱水", 9],
		["垃圾桶", 27],
		[stock, 3735]
	]) {
		assert.equal(routes.stats.matches[stage], expected, stage);
		assert.ok(stages[stage].rule.length <= 1024, `${stage} 矿典过滤卡超过 1024 字符上限`);
	}

	// 5. CSV 下载表行数与 B2+ 拓扑一致
	const countCsvRecords = text => {
		const rows = [];
		let row = [],
			cell = "",
			quoted = false;
		for (let i = 0; i < text.length; i++) {
			const ch = text[i];
			if (quoted) {
				if (ch === '"' && text[i + 1] === '"') {
					cell += '"';
					i++;
				} else if (ch === '"') quoted = false;
				else cell += ch;
			} else if (ch === '"') quoted = true;
			else if (ch === ",") {
				row.push(cell);
				cell = "";
			} else if (ch === "\r" || ch === "\n") {
				if (ch === "\r" && text[i + 1] === "\n") i++;
				row.push(cell);
				if (row.some(Boolean)) rows.push(row);
				row = [];
				cell = "";
			} else cell += ch;
		}
		if (cell || row.length) {
			row.push(cell);
			rows.push(row);
		}
		return rows.slice(1);
	};
	assert.equal(countCsvRecords(dataFile("supply.csv")).length, 39);
	assert.equal(countCsvRecords(dataFile("fluid-pipes.csv")).length, 101);
	assert.equal(countCsvRecords(dataFile("bastnasite.csv")).length, 30);
	assert.equal(countCsvRecords(dataFile("monazite.csv")).length, 34);
	assert.equal(countCsvRecords(dataFile("process-settings.csv")).length, 84);

	// 6. transport.csv 专项行（非 #ore/）须与 topology.json 的 transport.edges + transport.feeds 保持同步
	const transportSpecialRows = countCsvRecords(dataFile("transport.csv")).filter(r => !(r[11] ?? "").startsWith("#ore/"));
	assert.equal(
		transportSpecialRows.length,
		tr.edges.length + tr.feeds.length,
		`transport.csv 专项行数为 ${transportSpecialRows.length}，应与 topology.json（${tr.edges.length} edges + ${tr.feeds.length} feeds = ${tr.edges.length + tr.feeds.length}）一致`
	);
	const transportSpecialText = transportSpecialRows.map(r => r.join(",")).join("\n");
	for (const stale of ["真空干燥炉", "氢氯合成盐酸", "12 种实物白名单", "大化反-7号", "大化反-11号", "bast:51493"]) {
		assert.ok(!transportSpecialText.includes(stale), `transport.csv 残留旧版未同步内容「${stale}」`);
	}
});
