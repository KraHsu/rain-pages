// Run with Node 24: node --test tests/luv-ae.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildHomeGraph, buildUnitGraph, layoutGraph } from "../src/lib/luv-ae-graph.ts";

const load = name => JSON.parse(readFileSync(new URL(`../public/works/luv-ae/${name}.json`, import.meta.url), "utf8"));
const db = load("topology");
const graphs = load("graphs");
const { transport: tr, routes, stages } = db;
const all = [...tr.edges, ...tr.feeds, ...tr.pipes];
const items = new Map(routes.items.map((item, i) => [item.id, i]));
const gt = meta => `gregtech:gt.metaitem.01:${meta}`;
const bw = meta => `bartworks:gt.bwMetaGenerateddust:${meta}`;
const stock = "成品归仓";
const washed = "洗净矿专存";
const hub = "分拣主网";
const draws = all.filter(e => e.via.endsWith("按需取用"));
const steps = new Map(["mono", "bast", "indium", "ps"].flatMap(key => db[key].steps.map(s => [`${key}:${s.line}`, s])));
const filters = Object.entries(stages)
	.filter(([, s]) => s.rule)
	.map(([stage, s]) => [stage, new RegExp(s.rule)]);
const matches = tag => filters.filter(([, rule]) => rule.test(tag)).map(([stage]) => stage);

test("成品归仓精确排除 17 种中间粉，保留近名粉和不纯氯化镧例外", () => {
	const rule = new RegExp(stages[stock].rule);
	const excluded = new Set([
		"AcidicMonazitePowder",
		"Cerium(III)Oxide",
		"CeriumDioxide",
		"EuropiumOxide",
		"Hafnia-ZirconiaBlend",
		"Monazite",
		"MonaziteSulfate",
		"MonaziteRareEarthFiltrate",
		"MonaziteRareEarthHydroxideConcentrate",
		"NeutralizedMonaziteRareEarthFiltrate",
		"NeutralizedUraniumFiltrate",
		"SamaricResidue",
		"SaturatedMonaziteRareEarth",
		"Thorianite",
		"Thorium-PhosphateCake",
		"Thorium-PhosphateConcentrate",
		"UraniumFiltrate"
	]);
	assert.equal(excluded.size, 17);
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
		"gemMonazite",
		"nuggetThorianite",
		"quicksilver",
		"coal",
		"materialAspectShard",
		"sand"
	]) {
		assert.ok(rule.test(tag), tag);
	}
	for (const tag of [
		"dustPure",
		"dustPureIron",
		"dustImpure",
		"dustImpureIron",
		"dustImpureLanthanumChlorideExtra",
		"dustiron",
		"gem1",
		"nugget",
		"coalDust",
		"sandstone",
		"xdustIron"
	]) {
		assert.ok(!rule.test(tag), tag);
	}
});

test("跨环节物品均走 AE 主网，常规分流和图纸不再绕行导管", () => {
	const allowed = new Set(["主网分拣", "成品按需取用", "专存按需取用", "主网补库"]);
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
	for (const source of [stock, washed]) assert.ok(!line("home", "item", hub, source, source).both);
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
				// The first digestion tanks receive crushed ore from ordinary bulk sorting.
				assert.ok(
					tr.bulk.some(e => e.target === tr.nodes[ref].host && e.items.includes(items.get(input.id))),
					`${ref} 缺少 ${input.name}`
				);
			}
			for (const e of incoming) assert.equal(e.demand, input.qty, `${ref} · ${input.name}`);
		}
	}
});

test("13 条固体外供先补成品库存，两类库存均由 GT 2718 按需取料", () => {
	const feeds = tr.feeds.filter(e => !e.fluid);
	assert.equal(feeds.length, 13);
	assert.equal(draws.length, 16);
	for (const e of feeds) {
		assert.deepEqual([e.via, e.source, e.dst, e.target], ["主网补库", "外部网络", stock, stock]);
		assert.equal(e.consumer, tr.nodes[e.consumerRef].host);
		assert.equal(draws.filter(d => d.source === stock && d.id === e.id && d.dst === e.consumerRef && d.demand === e.demand).length, 1);
	}
	for (const [source, via, count, kinds] of [
		[stock, "成品按需取用", 14, 11],
		[washed, "专存按需取用", 2, 2]
	]) {
		const rows = draws.filter(e => e.source === source);
		assert.equal(rows.length, count);
		assert.equal(new Set(rows.map(e => e.id)).size, kinds);
		assert.deepEqual(new Set(rows.map(e => e.name)), new Set(stages[source].network.readItems));
		for (const e of rows) {
			assert.deepEqual([e.src, e.via, e.bus, e.target], [source, via, 2718, tr.nodes[e.dst].host], e.name);
			assert.equal(e.demand, steps.get(e.dst).inputs.find(m => m.id === e.id)?.qty, e.name);
			assert.equal(routes.items[items.get(e.id)]?.to, source, e.name);
		}
	}
	assert.deepEqual(
		new Map(draws.filter(e => e.source === washed).map(e => [e.id, e.demand])),
		new Map([
			[gt(6830), 27],
			[gt(6839), 9]
		])
	);
});

test("碳粉、铕粉、三氧化二铕粉和钙粉全部先归仓，再按配方取用", () => {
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

test("四种粉只匹配电解，普通线和独居石线的同种粉使用同一配方", () => {
	const inputs = new Map([
		[gt(2520), ["dustMonazite", "mono:22981", 2]],
		[bw(18), ["dustThorianite", "mono:23026", 3]],
		[bw(11028), ["dustCerium(III)Oxide", "mono:22997", 5]],
		[bw(11047), ["dustEuropiumOxide", "mono:23129", 2]]
	]);
	const inbound = tr.edges.filter(e => e.target === "电解" && !e.fluid);
	assert.deepEqual(new Set(inbound.map(e => e.id)), new Set(inputs.keys()));
	for (const [id, [tag, dst, batch]] of inputs) {
		assert.deepEqual(matches(tag), ["电解"]);
		assert.deepEqual(
			inbound.filter(e => e.id === id).map(e => [e.dst, e.via, e.demand]),
			[[dst, "主网分拣", batch]],
			tag
		);
		const i = items.get(id);
		const item = routes.items[i];
		assert.ok(routes.lookup.includes(i), tag);
		assert.deepEqual([item.to, item.batch], ["电解", batch]);
		assert.deepEqual(
			item.outputs.map(o => [routes.items[o.item].id, o.n, o.chance]),
			steps.get(dst).outputs.map(o => [o.id, o.qty, o.chance])
		);
		if (!["dustMonazite", "dustThorianite"].includes(tag)) continue;
		const sources = new Set(tr.bulk.filter(e => e.items.includes(i)).map(e => e.source));
		assert.ok(sources.has("末段粉碎") && sources.has("副粉离心"), tag);
	}
	assert.ok(routes.raw.find(o => o.tag === "rawOreThorianite").path.includes("电解"));
});

test("流体专管和常规回收流体数量不变", () => {
	const pipes = all.filter(e => e.fluid);
	assert.equal(pipes.length, 116);
	for (const e of pipes) assert.equal(e.via, "独立管道", e.id);
	assert.equal(tr.bulk.filter(e => e.via === "独立管道").flatMap(e => e.items).length, 8);
	assert.ok(pipes.some(e => e.id === "fluid:chloromethane" && e.source === "副粉离心" && e.target === "电解"));
	assert.ok(pipes.some(e => e.id === "fluid:leadzincsolution" && e.source === "特殊处理" && e.target === "电解"));
});

test("同配置并机合一，复用配方仍在同一组，异用途设备独立", () => {
	const graphs = load("graphs");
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
	for (const dose of ["独居石粉 ×2", "方钍石粉 ×3", "三氧化二铈粉 ×5", "氧化铕粉 ×2"]) {
		assert.ok(inputs[0].detail.includes(dose), dose);
	}
	const outputs = model.edges.filter(e => e.src === second && e.kind !== "pipe");
	assert.deepEqual(
		outputs.map(e => e.dst),
		["out:分拣主网"]
	);
});

test("ME 接口到每个实际去向只有一支箭头，单一去向省略标签，多去向保留过滤品种", () => {
	const branches = { 筛矿: 2, 气冰提取: 7, 独居石处理: 4, 异常检查: 0 };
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
			const wire = flows.find(w => w.dst === tr.nodes[e.dst].device);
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

test("ME 接口合线不影响主网取料、流体专管与回主网分拣", () => {
	const edges = Object.keys(stages).flatMap(stage => buildUnitGraph(db, graphs[stage], stage).edges);
	const pipes = edges.filter(e => e.kind === "pipe");
	const pulls = edges.filter(e => e.kind === "draw" && e.src === `in:${hub}`);
	const returns = edges.filter(e => e.kind === "item" && e.dst === `out:${hub}`);
	assert.deepEqual([pipes.length, pulls.length, returns.length], [114, 14, 30]);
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
	const file = name => readFileSync(new URL(`../public/works/luv-ae/${name}`, import.meta.url), "utf8");
	const cards = file("filters.txt").split(/\r?\n/);
	const checklist = file("retrofit.md");
	const settings = file("process-settings.csv");
	for (const [stage, info] of Object.entries(stages)) {
		if (info.rule) assert.ok(cards.includes(info.rule), stage);
		if (stage === "电解" || stage === stock) assert.ok(checklist.includes(info.rule));
		if (info.network.readItems) {
			const list = info.network.readItems.join("、");
			assert.ok(cards.includes(list) && checklist.includes(list));
		}
		if (info.network.parallel) assert.ok(settings.includes(info.network.machine));
	}
	const devices = new Set(draws.map(e => tr.nodes[e.dst].device));
	assert.equal(devices.size, 14);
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
