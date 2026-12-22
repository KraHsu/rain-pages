// Run with Node 24: node --test tests/luv-ae.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatCircuit, itemSearchScore } from "../src/lib/luv-ae.ts";
import { buildHomeGraph, buildUnitGraph, graphEdgesWithLoops, layoutGraph } from "../src/lib/luv-ae-graph.ts";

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
	assert.equal(names.size, 13021);
	assert.equal(names.get(gt(6830)), "洗净的方铅矿矿石");
	assert.equal(names.get(gt(5873)), "研磨沥青铀矿矿石");
	assert.equal(names.get(bw(11019)), "硫酸独居石粉");
	assert.equal(names.get(bw(11031)), "独居石罕土沉淀粉");
	assert.equal(names.get(bw(11047)), "氧化铕粉");
	assert.equal(names.get(bw(11050)), "氧化铕（III）粉");
	// GTNH 2.9.0, zh_CN, gregtech 5.09.54.265. Sorted UTF-8 rows from ItemStack.getDisplayName().
	const digest = createHash("sha256");
	for (const id of [...names.keys()].sort()) digest.update(`${id}\t${names.get(id)}\n`);
	assert.equal(digest.digest("hex"), "c98ebcbaae7a7ab9a107a636bf7dfcbd1901e3fe1c8d85b1b9cd571cd69e4ad4");
});

test("搜索兼容旧名，精确的游戏名、矿典和 ID 优先", () => {
	const galena = routes.items[items.get(gt(6830))];
	const sulfate = all.find(e => e.id === bw(11019));
	for (const key of [galena.id, galena.tag, galena.name]) assert.equal(itemSearchScore(routes, galena, key.toLowerCase()), 3);
	assert.equal(itemSearchScore(routes, galena, "洗净方铅矿"), 2);
	assert.equal(itemSearchScore(routes, galena, "方铅矿 · 洗净矿"), 2);
	assert.equal(itemSearchScore(routes, sulfate, "独居石硫酸盐粉"), 2);
	assert.equal(itemSearchScore(routes, sulfate, "硫酸独居石粉"), 3);
	assert.equal(itemSearchScore(routes, sulfate, "硫酸独居石"), 1);
	assert.equal(itemSearchScore(routes, sulfate, "洗净方铅矿"), 0);
});

test("成品归仓精确排除 17 种中间粉，保留近名粉和含杂氯化镧粉例外", () => {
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

test("流体专管包含常规回收和独立氦-3 输出", () => {
	const pipes = all.filter(e => e.fluid);
	assert.equal(pipes.length, 116);
	for (const e of pipes) assert.equal(e.via, "独立管道", e.id);
	assert.equal(tr.bulk.filter(e => e.via === "独立管道").flatMap(e => e.items).length, 9);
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
	for (const dose of ["独居石粉 ×2", "方钍石粉 ×3", "氧化铈（III）粉 ×5", "氧化铕粉 ×2"]) {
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
			const wire = flows.find(w => w.dst === (stage === "独居石处理" ? "subnet" : tr.nodes[e.dst].device));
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

test("独居石子网的三组实物白名单互斥，缓存、外送和各设备设置与下载文件一致", () => {
	const flows = monaziteTransfers();
	const config = stages.独居石处理.network.itemSubnet;
	const cards = readFileSync(new URL("../public/works/luv-ae/filters.txt", import.meta.url), "utf8").split(/\r?\n/);
	function checkCard(prefix, names) {
		const index = cards.findIndex(row => row.startsWith(prefix));
		assert.ok(index >= 0, prefix);
		assert.deepEqual(cards[index + 1].split("、").sort(), names.toSorted(), prefix);
	}
	for (const [key, rows] of Object.entries(flows)) {
		assert.deepEqual(config[key].toSorted(), rows.map(e => e.name).sort(), key);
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
	const checklist = readFileSync(new URL("../public/works/luv-ae/retrofit.md", import.meta.url), "utf8");
	function checkCell(label, names) {
		checkCard(label, names);
		const row = checklist.split(/\r?\n/).find(line => line.includes(label));
		assert.ok(row?.includes(names.join("、")), label);
	}
	checkCell("元件 1 · 主网来料（5 种）", config.incoming);
	checkCell("元件 2 · 内部周转（6 种）", config.internal);
	checkCard("回主网仅写存储总线", config.outgoing);
	const byDevice = Map.groupBy([...flows.incoming, ...flows.internal], e => tr.nodes[e.dst].device);
	for (const [device, rows] of byDevice)
		checkCard(
			`${device} · 子网`,
			rows.map(e => e.name)
		);
});

test("独居石子网汇集 5 种来料和 6 种中间品，按设备分流并统一外送 10 种产物", () => {
	const stage = "独居石处理";
	const model = buildUnitGraph(db, graphs[stage], stage);
	const { edges, nodes } = model;
	assert.deepEqual(
		nodes.filter(n => n.id === "subnet").map(n => n.role),
		["hub"]
	);
	assert.deepEqual([tr.edges.length, tr.pipes.length, tr.feeds.length, tr.bulk.length], [181, 1, 50, 34]);
	const { incoming, internal, outgoing } = monaziteTransfers();
	assert.deepEqual([incoming.length, internal.length, outgoing.length], [5, 6, 10]);
	const items = edges.filter(e => e.kind === "item");
	assert.deepEqual(new Set(items.map(e => `${e.src} → ${e.dst}`)), new Set([`in:${hub} → interface`, "interface → subnet", `subnet → out:${hub}`]));
	assert.equal(items.length, 3);
	const inlet = items.find(e => e.src === "interface");
	const outlet = items.find(e => e.src === "subnet");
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
	assert.equal(graph.edges.filter(e => e.kind === "pipe").length, 25);
	assert.equal(graph.edges.filter(e => e.kind === "draw" && e.src === `in:${hub}`).length, 4);
});

test("ME 接口合线不影响主网取料、流体专管与回主网分拣", () => {
	const edges = Object.keys(stages).flatMap(stage => buildUnitGraph(db, graphs[stage], stage).edges);
	const pipes = edges.filter(e => e.kind === "pipe");
	const pulls = edges.filter(e => e.kind === "draw" && e.src === `in:${hub}`);
	const returns = edges.filter(e => e.kind === "item" && e.dst === `out:${hub}`);
	assert.deepEqual([pipes.length, pulls.length, returns.length], [126, 14, 24]);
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

test("锑和钍只换洗剂，铀-238 仍水洗并热力离心，三种洗净矿经洁净粉进普通离心机", () => {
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
		["DeepIron", "dustIron"]
	]) {
		assert.deepEqual(path(ore), ["初段粉碎", "蒸馏水洗", "末段粉碎", "副粉离心", stock]);
		const washed = recipe(`crushedPurified${ore}`);
		assert.deepEqual(matches(washed.tag), ["末段粉碎"]);
		assert.deepEqual(washed.outputs.map(product), [
			[`dustPure${ore}`, 1, 10000],
			[byproduct, 1, 1000]
		]);
		assert.deepEqual(matches(`dustPure${ore}`), ["副粉离心"]);
		assert.deepEqual(recipe(`dustPure${ore}`).outputs.map(product), [
			[`dust${ore}`, 1, 10000],
			[byproduct, 1, 1111]
		]);
		assert.deepEqual(matches(`dust${ore}`), [stock]);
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
	assert.equal(fluids.size, 45);
	const digest = createHash("sha256");
	for (const id of [...fluids.keys()].sort()) digest.update(`${id}\t${fluids.get(id)}\n`);
	assert.equal(digest.digest("hex"), "5107c9775583168ac45c8cf396b0c7eced51a811f6ff4ffbbb74e3b0094e0f58");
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
			const from = (stage === flow.source || flow.src === "制药储氢罐" ? "" : "in:") + (src?.device ?? flow.src);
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
	const expected = tr.edges.filter(e => e.fluid && tr.nodes[e.src] && tr.nodes[e.src].device === tr.nodes[e.dst]?.device);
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
});

test("多电路共机按染色总线和输入仓分组，控制器电路对所有组共享", () => {
	const plans = Object.values(stages).flatMap(stage => stage.network.reactors ?? []);
	const [first, second] = plans;
	assert.equal(first.device, tr.nodes["mono:38480"].device);
	assert.equal(first.controller, null);
	assert.equal(second.controller, 1);
	assert.equal(second.device, tr.nodes["mono:38498"].device);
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
		const text = readFileSync(new URL(`../public/works/luv-ae/${name}`, import.meta.url), "utf8");
		assert.doesNotMatch(text, /控制器[放保].{0,3}14|子网总线电路槽设 12/);
		assert.ok(text.includes("GT 70") && text.includes("红") && text.includes("蓝"));
	}
});
