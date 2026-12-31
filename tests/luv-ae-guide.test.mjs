import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import {
	BLOCKS,
	HATCHES,
	STRUCTURES,
	placeHatches,
	serviceHatches,
	structureBom,
	structureOf,
	structureSize,
	textureLayers
} from "../src/lib/luv-ae-3d.ts";
import { GUIDE_STEPS, parsePipes, pipesOf } from "../src/lib/luv-ae-guide.ts";
import { buildQuads } from "../src/lib/luv-ae-mesh.ts";
import { hubScene, rigScene, stageRigs } from "../src/lib/luv-ae-scenes.ts";
import { parseHash } from "../src/lib/luv-ae.ts";

const dir = new URL("../public/works/luv-ae/", import.meta.url);
const read = name => readFileSync(new URL(name, dir), "utf8");
const db = JSON.parse(read("topology.json"));
const graphs = JSON.parse(read("graphs.json"));
const stages = Object.keys(db.stages);
const rigsOf = stage => stageRigs(db, graphs, stage);
const scenesOf = step => {
	const rigs = step.stages.flatMap(rigsOf);
	return [...step.scenes.map(s => [`${step.id}/${s.id}`, s.build({ db, graphs, rigs })]), ...rigs.map(r => [r.device, rigScene(r)])];
};

test("结构方块数与施工手册一致", () => {
	const count = (id, block) => structureBom(id).find(b => b.block === block)?.count;
	assert.equal(count("magnet", "glass"), 12);
	assert.ok(structureBom("magnet").some(b => b.count === 37));
	assert.equal(count("thermal", "coilTpv"), 16);
	assert.equal(count("thermal", "solenoid"), 6);
	assert.equal(count("lcr", "coil"), 1);
	assert.equal(count("ebf", "coil"), 16);
	assert.equal(structureOf("化学脱水机 III"), "chemicalDehydrator");
	assert.equal(STRUCTURES.chemicalDehydrator.meta, 815);
	assert.equal(STRUCTURES.chemicalDehydrator.casing, "hullIv");
	assert.deepEqual(structureSize("chemicalDehydrator"), { width: 1, height: 1, depth: 1 });
	assert.deepEqual(structureBom("chemicalDehydrator"), []);
	assert.ok(STRUCTURES.ebf.note.includes("顶层与底层均可装流体输出仓"));
	assert.ok(STRUCTURES.chemplant.note.includes("57 块分级机械方块"));
});

test("每台设备的仓室都能放进合法位置", () => {
	let machines = 0;
	for (const rig of stages.flatMap(rigsOf)) {
		machines++;
		const { placed, left } = placeHatches(rig.structure, [...rig.hatches, ...serviceHatches(rig.structure)]);
		assert.deepEqual(left, [], rig.device);
		assert.equal(new Set(placed.map(h => h.pos.join())).size, placed.length, rig.device);
	}
	const bastRigs = rigsOf("氟碳镧铈矿处理");
	assert.equal(bastRigs.length, 10);
	assert.equal(rigsOf("独居石处理").length, 8);
	assert.equal(machines, 44);
	const dehydRig = rigsOf("脱水").find(r => r.device === "脱水-真空干燥炉-1号");
	assert.equal(dehydRig?.structure, "dehydrator");
	assert.equal(dehydRig.hatches.length + serviceHatches(dehydRig.structure).length, 9);
	const electro2Rig = rigsOf("电解").find(r => r.device === "电解-工业电解机-2号");
	assert.equal(electro2Rig.hatches.length + serviceHatches(electro2Rig.structure).length, 16);
	const ebf1 = bastRigs.find(r => r.device === "氟碳镧铈矿处理-工业高炉-1号");
	assert.ok(ebf1?.hatches.some(h => h.kind === "fluidOut" && h.top && h.label?.includes("氟")));
	const lcr1 = bastRigs.find(r => r.device === "氟碳镧铈矿处理-大型化学反应釜-1号");
	assert.equal(lcr1.hatches.length + serviceHatches(lcr1.structure).length, 13);
	const lcr2 = bastRigs.find(r => r.device === "氟碳镧铈矿处理-大型化学反应釜-2号");
	assert.equal(lcr2.hatches.length + serviceHatches(lcr2.structure).length, 9);
	const digester = rigsOf("独居石处理").find(r => r.device === "独居石处理-煮解池-1号");
	assert.equal(digester.hatches.length + serviceHatches(digester.structure).length, 9);
});

test("子网总线数量与手册一致", () => {
	const buses = (stage, kind, net) =>
		rigsOf(stage).flatMap(r => r.hatches.filter(h => h.kind === kind && (!net || h.name?.startsWith(net)))).length;
	assert.equal(buses("独居石处理", "meOut"), 8);
	assert.equal(buses("独居石处理", "meIn", "子网"), 6);
	assert.equal(buses("独居石处理", "meIn", "主网"), 4);
	assert.equal(buses("独居石处理", "meIn", "氟碳子网"), 1);
	assert.equal(buses("氟碳镧铈矿处理", "meOut"), 6);
	assert.equal(buses("氟碳镧铈矿处理", "meIn", "子网"), 5);
	assert.equal(buses("氟碳镧铈矿处理", "meIn", "子网") + buses("独居石处理", "meIn", "氟碳子网"), 6);
	assert.equal(buses("氟碳镧铈矿处理", "meIn", "主网"), 4);
	assert.equal(buses("氟碳镧铈矿处理", "itemIn"), 1);
	assert.equal(buses("特殊处理", "meIn", "子网"), 1);
	assert.equal(buses("特殊处理", "meIn", "主网"), 1);
	assert.equal(buses("特殊处理", "meOut"), 1);

	const mainStockBuses = stages.reduce((sum, s) => sum + buses(s, "meIn", "主网"), 0);
	assert.equal(mainStockBuses, 11);
	const hub = hubScene();
	assert.ok(hub.parts.find(p => p.key === "controller")?.detail?.includes("已用 53"));
	assert.ok(hub.parts.find(p => p.key === "face2")?.detail?.includes("11 频道，接 11 只主网 GT 2718"));

	const digester = rigsOf("独居石处理").find(r => r.device === "独居石处理-煮解池-1号");
	assert.ok(
		digester?.hatches.some(h => h.kind === "meIn" && h.name?.startsWith("氟碳子网") && h.label?.includes("粉碎的氟碳镧铈矿矿石")),
		"独居石煮解池 1 号应跨挂氟碳子网 GT 2718（粉碎的氟碳镧铈矿矿石）"
	);
	assert.ok(digester?.hatches.some(h => h.kind === "fluidOut" && h.label?.includes("氟碳镧铈稀土浊溶液")));

	const electro2 = rigsOf("电解").find(r => r.device === "电解-工业电解机-2号");
	const electro2Buses = electro2?.hatches.filter(h => h.kind === "meIn") ?? [];
	assert.equal(electro2Buses.length, 2, "电解 2 号 30 种粉应分 2 只手动 GT 2718");
	const electro2ItemsText = electro2Buses.map(b => b.label).join("、");
	for (const item of [
		"独居石粉",
		"方钍石粉",
		"氧化铈（III）粉",
		"氧化铕粉",
		"烧绿石粉",
		"红锆石粉",
		"氯化镧粉",
		"氧化钕粉",
		"硝酸铽粉",
		"重晶石粉",
		"钇砷铜矿（Cd）粉",
		"溴硫银汞粉",
		"磷钇矿粉"
	]) {
		assert.ok(electro2ItemsText.includes(item), `电解 2 号 3D 子网 GT 2718 缺少 ${item}`);
	}
	const electro2In = electro2?.hatches.filter(h => h.kind === "fluidIn").map(h => h.label) ?? [];
	for (const f of ["氯甲烷", "氟化钙", "氢氟酸"]) assert.ok(electro2In.includes(f), `电解 2 号缺少输入仓 ${f}`);
	const electro2Out = electro2?.hatches.filter(h => h.kind === "fluidOut").map(h => h.label) ?? [];
	for (const f of ["氧", "氢", "氯", "氟", "氮", "汞", "熔融溴"]) assert.ok(electro2Out.includes(f), `电解 2 号缺少输出仓 ${f}`);

	const dehyd1 = rigsOf("脱水").find(r => r.device === "脱水-真空干燥炉-1号");
	const dehydBus = dehyd1?.hatches.find(h => h.kind === "meIn");
	for (const item of [
		"铈硅石粉",
		"氟碳铈矿粉",
		"硅铍钇矿（Ce）粉",
		"硅铍钇矿（Y）粉",
		"硫砷铱粉",
		"莱普生石粉",
		"锗铀钇矿粉",
		"钛铌铅钠石粉",
		"钛锆钍矿粉"
	]) {
		assert.ok(dehydBus?.label?.includes(item), `脱水 1 号 3D GT 2718 缺少 ${item}`);
	}
	const dehydOut = dehyd1?.hatches.filter(h => h.kind === "fluidOut").map(h => h.label) ?? [];
	for (const f of ["氧", "氢", "液钠", "氟"]) assert.ok(dehydOut.includes(f), `脱水 1 号缺少输出仓 ${f}`);

	const acidBathRig = rigsOf("酸氢浸洗").find(r => r.device === "酸氢浸洗-工业化学浸洗机-1号");
	const acidBus = acidBathRig?.hatches.find(h => h.kind === "meIn");
	for (const item of ["粉碎的氟石（F）矿石", "洗净的锂云母矿石", "铀滤渣粉", "氟碳镧铈稀土氧化物粉"]) {
		assert.ok(acidBus?.label?.includes(item), `酸氢浸洗 3D GT 2718 缺少 ${item}`);
	}
	const acidFluids = acidBathRig?.hatches.filter(h => h.kind === "fluidIn").map(h => h.label) ?? [];
	assert.equal(acidFluids.length, 3);
	for (const f of ["氢", "氢氯酸", "氢氟酸"]) {
		assert.ok(acidFluids.includes(f), `酸氢浸洗 3D 输入仓缺少 ${f}`);
	}

	const sifter1 = rigsOf("筛矿").find(r => r.device === "筛矿-工业筛选机-1号");
	assert.ok(sifter1?.hatches.some(h => h.kind === "fluidIn" && h.label?.includes("稀释氟碳镧铈泥浆")));
	assert.ok(sifter1?.hatches.some(h => h.kind === "fluidOut" && h.label?.includes("过滤氟碳镧铈泥浆")));

	const centrifuge1 = rigsOf("副粉离心").find(r => r.device === "副粉离心-工业离心机-1号");
	const centrifugeManualBus = centrifuge1?.hatches.find(h => h.kind === "meIn" && h.name?.includes("GT 2718"));
	assert.ok(centrifugeManualBus?.label?.includes("氧化铈稀土氧化物粉") && centrifugeManualBus?.label?.includes("深渊铁粉"));
	assert.ok(centrifuge1?.hatches.some(h => h.kind === "fluidIn" && h.label?.includes("氟碳镧铈罕土氧化物悬浊液")));
	assert.ok(centrifuge1?.hatches.some(h => h.kind === "fluidOut" && h.label?.includes("稀释丙酮")));
});

test("全站 14 台需编程电路设备在 3D 清单中均准确标出电路号与设号方式", () => {
	const byDevice = new Map(stages.flatMap(rigsOf).map(r => [r.device, r]));
	const painted = "独居石处理-大型化学反应釜-1号";
	const separated = "氟碳镧铈矿处理-工业搅拌机-1号";
	const busSingle = [
		["独居石处理-大型化学反应釜-2号", "01"],
		["过硫酸钠浸洗-大型化学反应釜-1号", "07"],
		["过硫酸钠浸洗-大型化学反应釜-2号", "09"],
		["独居石处理-溶解罐-1号", "09"],
		["氟碳镧铈矿处理-工业高炉-1号", "01"],
		["氟碳镧铈矿处理-大型化学反应釜-1号", "01"],
		["特殊处理-大型化学反应釜-1号", "08"],
		["特殊处理-大型化学反应釜-2号", "09"]
	];
	const pureFluid = [
		["过硫酸钠浸洗-工业电解机-1号", "01"],
		["氟碳镧铈矿处理-石油裂化机-1号", "01"],
		["氟碳镧铈矿处理-埃克森美孚化工厂-1号", "21"]
	];
	const singleBlock = [["氟碳镧铈矿处理-化学脱水机 III-1号", "08"]];
	const expected = [painted, separated, ...busSingle.map(([d]) => d), ...pureFluid.map(([d]) => d), ...singleBlock.map(([d]) => d)];
	assert.equal(expected.length, 14);
	const withCircuit = [...byDevice.values()].filter(r => r.controllerDetail).map(r => r.device);
	assert.deepEqual(withCircuit.sort(), [...expected].sort());
	assert.equal(byDevice.get("氟碳镧铈矿处理-工业高炉-2号")?.controllerDetail, undefined);

	// 1 台喷色多电路
	const paintedScene = rigScene(byDevice.get(painted));
	const paintedCtrl = paintedScene.parts.find(p => p.key === "controller");
	assert.ok(paintedCtrl?.detail?.includes("控制器格留空") && paintedCtrl.detail.includes("红 14") && paintedCtrl.detail.includes("蓝 12"));
	assert.ok(paintedScene.parts.some(p => p.paint === "红色" && p.detail?.includes("虚拟电路 14 号")));
	assert.ok(paintedScene.parts.some(p => p.paint === "蓝色" && p.detail?.includes("虚拟电路 12 号")));

	// 1 台输入分离无色双电路（氟碳搅拌机 1 号）
	const sepScene = rigScene(byDevice.get(separated));
	const sepCtrl = sepScene.parts.find(p => p.key === "controller");
	assert.ok(sepCtrl?.detail?.includes("控制器格留空") && sepCtrl.detail.includes("开启输入分离") && sepCtrl.detail.includes("无色 06 / 07"));
	assert.ok(sepScene.parts.some(p => p.name.includes("GT 70") && p.detail?.includes("虚拟电路 06 号")));
	assert.ok(sepScene.parts.some(p => p.name.includes("GT 2718") && p.detail?.includes("虚拟电路 07 号")));
	assert.ok(!sepScene.parts.some(p => p.paint === "红色" || p.paint === "蓝色"));

	// 8 台带 GT 2718 单电路（含独居石处理-大型化学反应釜-2号、氟碳-大型化学反应釜-1号）
	for (const [device, nn] of busSingle) {
		const scene = rigScene(byDevice.get(device));
		const ctrl = scene.parts.find(p => p.key === "controller");
		assert.ok(
			ctrl?.detail?.includes(`设 ${nn} 号电路`) && ctrl.detail.includes("GT 2718 虚拟电路格") && ctrl.detail.includes("实体编程电路"),
			device
		);
		const bus = scene.parts.find(p => p.key.startsWith("hatch:") && p.detail?.includes(`虚拟电路 ${nn} 号`));
		assert.ok(bus?.name.includes("GT 2718"), device);
		assert.equal(bus.detail.indexOf("虚拟电路"), bus.detail.lastIndexOf("虚拟电路"), device);
	}
	const r2Bus = rigScene(byDevice.get("独居石处理-大型化学反应釜-2号")).parts.find(
		p => p.key.startsWith("hatch:") && p.detail?.includes("虚拟电路 01 号")
	);
	assert.ok(r2Bus?.name.startsWith("子网") && r2Bus.detail.includes("二氧化铈粉"));
	const bastR1Bus = rigScene(byDevice.get("氟碳镧铈矿处理-大型化学反应釜-1号")).parts.find(
		p => p.key.startsWith("hatch:") && p.detail?.includes("虚拟电路 01 号")
	);
	assert.ok(bastR1Bus?.name.startsWith("子网") && bastR1Bus.detail.includes("湿稀土氧化物粉") && bastR1Bus.detail.includes("钐稀土精粉"));

	// 3 台纯流体无输入总线单电路多方块
	for (const [device, nn] of pureFluid) {
		const rig = byDevice.get(device);
		assert.ok(!rig.hatches.some(h => h.kind === "meIn" || h.kind === "itemIn"), device);
		const ctrl = rigScene(rig).parts.find(p => p.key === "controller");
		assert.ok(ctrl?.detail?.includes(`控制器物品格放实体编程电路 ${nn} 号`) && ctrl.detail.includes("GT 70"), device);
	}

	// 1 台单方块物理电路机（化学脱水机 III GT 815）
	for (const [device, nn] of singleBlock) {
		const rig = byDevice.get(device);
		assert.equal(rig.structure, "chemicalDehydrator", device);
		assert.equal(rig.hatches.length, 0, device);
		const ctrl = rigScene(rig).parts.find(p => p.key === "controller");
		assert.ok(ctrl?.detail?.includes("GT 815") && ctrl.detail.includes(`实体编程电路 ${nn} 号`) && ctrl.detail.includes("0 AE 频道"), device);
	}
});

test("场景与清单引用的贴图都存在，贴图目录保持轻量", () => {
	const used = new Set([
		...Object.values(BLOCKS).flatMap(b => [b.tex, b.top, b.front]),
		...Object.values(HATCHES).flatMap(h => h.tex),
		...Object.values(STRUCTURES).flatMap(s => s.face),
		...GUIDE_STEPS.flatMap(s => s.parts.map(p => p.icon))
	]);
	for (const step of GUIDE_STEPS) {
		for (const [name, scene] of scenesOf(step)) {
			assert.ok(scene.voxels.length, name);
			const keys = new Set(scene.parts.map(p => p.key));
			for (const voxel of scene.voxels) assert.ok(keys.has(voxel.part), `${name} ${voxel.part}`);
			for (const quad of buildQuads(scene)) used.add(quad.tex);
			for (const part of scene.parts) used.add(part.icon);
		}
	}
	const files = new Set([...used].filter(Boolean).flatMap(tex => textureLayers(tex).map(layer => `${layer.name}.png`)));
	for (const file of files) assert.ok(existsSync(new URL(`textures/${file}`, dir)), file);
	assert.deepEqual(
		readdirSync(new URL("textures/", dir)).filter(f => f.endsWith(".png") && !files.has(f)),
		[],
		"未使用的贴图"
	);
	console.log(
		readdirSync(new URL("textures/", dir))
			.filter(f => f.endsWith(".png") && !files.has(f))
			.join("\n")
	);
	const bytes = readdirSync(new URL("textures/", dir)).reduce((sum, f) => sum + statSync(new URL(`textures/${f}`, dir)).size, 0);
	assert.ok(bytes < 64 * 1024, `${bytes}`);
});

const PX = 1 / 16;
const near = (a, b) => Math.abs(a - b) < 0.01;
const sceneOf = id => {
	const [stepId, sceneId] = id.split("/");
	const step = GUIDE_STEPS.find(s => s.id === stepId);
	return step.scenes.find(s => s.id === sceneId).build({ db, graphs, rigs: step.stages.flatMap(rigsOf) });
};
const boxesWith = (scene, tex) => scene.voxels.filter(v => v.skin && Object.values(v.skin).some(s => s?.tex?.includes(tex)));
/** Box size as [cross section, length along its direction]. */
const shapeOf = ({ size, skin }) => {
	const axis = { left: 0, right: 0, top: 1, bottom: 1, front: 2, back: 2 }[skin.toward];
	return [size[(axis + 1) % 3], size[axis]];
};

test("线缆与导管按游戏尺寸绘制", () => {
	const hub = sceneOf("hub/hub");
	assert.ok(boxesWith(hub, "ae_covered_main").every(v => near(shapeOf(v)[0], 6 * PX)));
	assert.ok(boxesWith(hub, "ae_dense_main").every(v => near(shapeOf(v)[0], 10 * PX)));
	for (const id of ["hub/hub", "reagent/loop", "bastnasite/buffers", "indium/chain"]) {
		const tubes = sceneOf(id).voxels.filter(v => v.skin?.side.tile === 0.5);
		assert.ok(tubes.length, id);
		for (const tube of tubes) assert.ok(shapeOf(tube)[0] >= 0.18 && shapeOf(tube)[0] < 0.19, id);
		assert.ok(boxesWith(sceneOf(id), "p_connector").length >= 2, id);
	}
});

test("总线、终端、发信器、石英纤维、覆盖板与比较器按游戏尺寸绘制", () => {
	const shapes = (scene, part) =>
		scene.voxels
			.filter(v => v.part === part && v.skin)
			.map(shapeOf)
			.map(([width, length]) => [Math.round((width / PX) * 10) / 10, Math.round((length / PX) * 10) / 10]);
	const hub = sceneOf("hub/hub");
	assert.deepEqual(shapes(hub, "bus0"), [
		[6, 3],
		[12, 1],
		[10, 1]
	]);
	assert.deepEqual(shapes(hub, "import"), [
		[6, 3],
		[10, 2]
	]);
	assert.deepEqual(shapes(hub, "terminal"), [
		[6, 3],
		[12, 2]
	]);
	assert.deepEqual(shapes(hub, "fiber0")[0], [4, 6]);
	assert.deepEqual(shapes(hub, "comparator")[0], [16, 2]);
	assert.deepEqual(shapes(sceneOf("monazite/subnet"), "emitter").slice(0, 2), [
		[4, 2],
		[2, 5]
	]);
	const buffers = sceneOf("bastnasite/buffers");
	assert.deepEqual(shapes(buffers, "hfcover"), [[16, 1]]);
	assert.equal(boxesWith(buffers, "ae_covered").length, 0);
	assert.ok(buffers.parts.find(p => p.key === "hf")?.detail?.includes("≥ 64,000 L"));
	assert.ok(buffers.parts.find(p => p.key === "hfcover")?.detail?.includes("32,000 L"));
	assert.ok(buffers.parts.find(p => p.key === "hfcover")?.detail?.includes("严禁门控控制器"));
	assert.ok(buffers.parts.find(p => p.key === "e2")?.detail?.includes("严禁门控电解-2号控制器"));
	assert.ok(buffers.parts.find(p => p.key === "hfgate")?.detail?.includes("不控电解机本体"));
});

test("管身贴图沿管子走向，任何方向都一样", () => {
	for (const toward of ["left", "right", "top", "bottom", "front", "back"]) {
		const axis = { left: 0, right: 0, top: 1, bottom: 1, front: 2, back: 2 }[toward];
		const size = [0.2, 0.2, 0.2];
		size[axis] = 2;
		const scene = { voxels: [{ at: [0, 0, 0], size, part: "tube", skin: { toward, side: { tex: "p_ender", tile: 0.5 } } }], parts: [] };
		const sides = buildQuads(scene).filter(q => q.uv[0] === 0 && Math.abs(q.corners[1][axis] - q.corners[0][axis]) > 0.3);
		assert.equal(sides.length, 16, toward);
		for (const quad of sides) assert.deepEqual(quad.uv, [0, 0, 1, 1]);
	}
});

test("教程覆盖全部环节，任务编号唯一，链接与规则有效", () => {
	const covered = GUIDE_STEPS.flatMap(s => s.stages);
	assert.deepEqual([...covered].sort(), [...stages].sort());
	const ids = GUIDE_STEPS.flatMap(s => s.tasks.map(t => t.id));
	assert.equal(new Set(ids).size, ids.length);
	const ruled = GUIDE_STEPS.flatMap(s => s.rules);
	assert.deepEqual([...ruled].sort(), stages.filter(s => db.stages[s].rule).sort());
	for (const { hash } of GUIDE_STEPS.flatMap(s => [...s.links, ...s.tasks.flatMap(t => t.link ?? [])])) {
		const route = parseHash(`#${hash}`);
		assert.equal(route.view, hash.split("/")[0], hash);
		if (["unit", "cards"].includes(route.view) && route.param1) assert.ok(db.stages[route.param1], hash);
	}
	assert.equal(parseHash("#guide/monazite/独居石处理-溶解罐-1号").param2, "独居石处理-溶解罐-1号");
});

test("流体接线表逐行解析，教程各步合计覆盖全部设备管道", () => {
	const pipes = parsePipes(read("fluid-pipes.csv"));
	assert.equal(pipes.length, 101);
	const shown = new Set(GUIDE_STEPS.flatMap(s => pipesOf(s, pipes)));
	assert.equal(shown.size, pipes.length);
	for (const pipe of pipes) assert.ok(shown.has(pipe), `${pipe.from} → ${pipe.to}`);
});

test("教程与 3D 源码不含禁用旧译名", () => {
	const banned = [
		"ME 工作台",
		"ME 电平发信器",
		"ME 输出总线",
		"仅写",
		"去漆",
		"矿典卡",
		"沉积粉",
		"过硫酸钠浸洗机",
		"水密钢",
		"制药储氢罐",
		"。。"
	];
	for (const file of ["luv-ae-3d.ts", "luv-ae-guide.ts", "luv-ae-mesh.ts", "luv-ae-scenes.ts", "luv-ae-three.ts"]) {
		const text = readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8");
		for (const word of banned) assert.ok(!text.includes(word), `${file}: ${word}`);
	}
});
