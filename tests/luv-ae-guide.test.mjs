import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { BLOCKS, HATCHES, STRUCTURES, placeHatches, serviceHatches, structureBom } from "../src/lib/luv-ae-3d.ts";
import { GUIDE_STEPS, parsePipes, pipesOf } from "../src/lib/luv-ae-guide.ts";
import { buildQuads } from "../src/lib/luv-ae-mesh.ts";
import { rigScene, stageRigs } from "../src/lib/luv-ae-scenes.ts";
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
});

test("每台设备的仓室都能放进合法位置", () => {
	let machines = 0;
	for (const rig of stages.flatMap(rigsOf)) {
		machines++;
		const { placed, left } = placeHatches(rig.structure, [...rig.hatches, ...serviceHatches(rig.structure)]);
		assert.deepEqual(left, [], rig.device);
		assert.equal(new Set(placed.map(h => h.pos.join())).size, placed.length, rig.device);
	}
	assert.equal(rigsOf("氟碳镧铈矿处理").length, 35);
	assert.equal(rigsOf("独居石处理").length, 8);
	assert.ok(machines >= 60);
});

test("子网总线数量与手册一致", () => {
	const buses = (stage, kind, net) =>
		rigsOf(stage).flatMap(r => r.hatches.filter(h => h.kind === kind && (!net || h.name?.startsWith(net)))).length;
	assert.equal(buses("独居石处理", "meOut"), 8);
	assert.equal(buses("独居石处理", "meIn", "子网"), 6);
	assert.equal(buses("独居石处理", "meIn", "主网"), 4);
	assert.equal(buses("氟碳镧铈矿处理", "meOut"), 24);
	assert.equal(buses("氟碳镧铈矿处理", "meIn", "子网"), 19);
	assert.equal(buses("氟碳镧铈矿处理", "meIn", "主网"), 6);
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
	for (const tex of used) if (tex) assert.ok(existsSync(new URL(`textures/${tex}.png`, dir)), tex);
	const bytes = readdirSync(new URL("textures/", dir)).reduce((sum, f) => sum + statSync(new URL(`textures/${f}`, dir)).size, 0);
	assert.ok(bytes < 64 * 1024, `${bytes}`);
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
	assert.equal(pipes.length, 126);
	const shown = new Set(GUIDE_STEPS.flatMap(s => pipesOf(s, pipes)));
	for (const pipe of pipes) if (!shown.has(pipe)) assert.equal(pipe.from, "制药储氢罐", `${pipe.from} → ${pipe.to}`);
});

test("教程与 3D 源码不含禁用旧译名", () => {
	const banned = ["ME 工作台", "ME 电平发信器", "ME 输出总线", "仅写", "去漆", "矿典卡", "沉积粉", "过硫酸钠浸洗机", "水密钢", "。。"];
	for (const file of ["luv-ae-3d.ts", "luv-ae-guide.ts", "luv-ae-mesh.ts", "luv-ae-scenes.ts", "luv-ae-three.ts"]) {
		const text = readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8");
		for (const word of banned) assert.ok(!text.includes(word), `${file}: ${word}`);
	}
});
