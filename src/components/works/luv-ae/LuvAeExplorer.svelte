<script lang="ts">
import { onMount, tick } from "svelte";
import "./luv-ae.css";
import Icon from "$components/Icon.svelte";
import SetupBadge from "./SetupBadge.svelte";
import ReagentGraph from "./ReagentGraph.svelte";
import RareEarthView from "./RareEarthView.svelte";
import OreTraceView from "./OreTraceView.svelte";
import SupplyView from "./SupplyView.svelte";
import LinksView from "./LinksView.svelte";
import GraphInspector from "./GraphInspector.svelte";
import MonaziteStorage from "./MonaziteStorage.svelte";
import GuideView from "./GuideView.svelte";
import BlockIcon from "./BlockIcon.svelte";
import BlueprintGraph, { type GraphPick } from "./BlueprintGraph.svelte";
import { BAST_STAGE, DOWNLOAD_FILES, ELECTRO_STAGE, HUB_NAME, INDIUM_STAGE, LANE_TITLES, MONO_STAGE, PS_REAGENT_PATH, PS_STAGE, RARE_LINES, STOCK_STAGE, TABS, displayName, formatCount, matchLabel, parseHash, type GraphsData, type ParsedRoute, type SupplyEdge, type TopologyData } from "$lib/luv-ae";
import { buildHomeGraph, buildUnitGraph, type GraphNode } from "$lib/luv-ae-graph";
import { structureDef } from "$lib/luv-ae-3d";
import { stageRigs } from "$lib/luv-ae-scenes";
import { stepOfStage } from "$lib/luv-ae-guide";

let db = $state.raw<TopologyData>();
let graphs = $state.raw<GraphsData>();
/** Node or wire selected on the current blueprint. */
let pick = $state<GraphPick>(null);
let loading = $state(true);
let loadError = $state("");

let route = $state<ParsedRoute>({ view: "home", param1: "", param2: "", param3: "", param4: "" });
let activeStation = $state(MONO_STAGE);
let inspectorStage = $state(MONO_STAGE);
let activeOre = $state<number>(0);

let rootEl = $state<HTMLDivElement>();
let asideEl = $state<HTMLElement>();
let filesDialog = $state<HTMLDialogElement>();
let toast = $state("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let copiedStage = $state("");
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
let hoverTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Preview a stage in the inspector. Pointer hover waits briefly so that sweeping the
 * cursor across other cards on the way to the inspector does not replace its content.
 */
function previewStage(stageName: string, immediate = false) {
	clearTimeout(hoverTimer);
	const apply = () => {
		activeStation = stageName;
		inspectorStage = stageName;
	};
	if (immediate) apply();
	else hoverTimer = setTimeout(apply, 140);
}

function notify(msg: string) {
	toast = msg;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => (toast = ""), 1600);
}

async function copyRule(stageName: string) {
	const rule = db?.stages[stageName]?.rule;
	if (!rule) return;
	try {
		await navigator.clipboard.writeText(rule);
		notify(`已复制 ${stageName} 矿典过滤卡规则`);
		copiedStage = stageName;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copiedStage = ""), 1600);
	} catch {
		notify("剪贴板写入失败");
	}
}

function applyHash(data: TopologyData, rawHash: string) {
	const parsed = parseHash(rawHash);
	// Resolve bookmarked reagent names from before the client translation update.
	if (parsed.view === "supply" && parsed.param1 && !parsed.param2) {
		const material = data.supply.materials.find(m => m.id.startsWith("fluid:") && data.routes.aliases?.[m.id]?.includes(parsed.param1));
		if (material) parsed.param1 = material.name;
	}
	const prev = route;
	route = parsed;
	clearTimeout(hoverTimer);

	// A new screen starts at its top; links that target something inside a screen handle their own scrolling.
	const sameScreen = prev.view === parsed.view && prev.param1 === parsed.param1 && prev.param2 === parsed.param2;
	if (!sameScreen) pick = null;
	const hasAnchor = parsed.view === "cards" ? Boolean(parsed.param1) : Boolean(parsed.param3);
	if (!sameScreen && !hasAnchor) {
		tick().then(() => {
			if (rootEl && rootEl.getBoundingClientRect().top < 0) rootEl.scrollIntoView({ block: "start" });
		});
	}

	if (parsed.view === "unit" && parsed.param1 && data.stages[parsed.param1]) {
		activeStation = parsed.param1;
		inspectorStage = parsed.param1;
	} else if (parsed.view === "home") {
		inspectorStage = activeStation;
	} else if (parsed.view === "cards") {
		inspectorStage = parsed.param1 && data.stages[parsed.param1] ? parsed.param1 : STOCK_STAGE;
	} else if (parsed.view === "ore") {
		const target = parsed.param1;
		const items = data.routes.items;
		let found = target ? data.routes.raw.find(o => o.tag === target)?.item : undefined;
		if (target && found == null) {
			found = items.findIndex(item => item.id === target || item.tag === target);
		}
		if (found != null && found >= 0) activeOre = found;
	}
}

async function loadTopology() {
	loading = true;
	loadError = "";
	try {
		const [res, graphRes] = await Promise.all([fetch("/works/luv-ae/topology.json"), fetch("/works/luv-ae/graphs.json")]);
		if (!res.ok || !graphRes.ok) throw new Error(`HTTP ${res.ok ? graphRes.status : res.status}`);
		const data = (await res.json()) as TopologyData;
		graphs = (await graphRes.json()) as GraphsData;
		db = data;
		const defaultRedstone = data.routes.raw.find(r => r.tag === "rawOreRedstone") ?? data.routes.raw[0];
		if (defaultRedstone) activeOre = defaultRedstone.item;
		applyHash(data, window.location.hash);
	} catch (err) {
		loadError = err instanceof Error ? err.message : "数据加载失败";
	} finally {
		loading = false;
	}
}

onMount(() => {
	loadTopology();
	const onHashChange = () => {
		if (db) applyHash(db, window.location.hash);
	};
	window.addEventListener("hashchange", onHashChange);
	return () => window.removeEventListener("hashchange", onHashChange);
});

function stageSupplyEdges(stageName: string): SupplyEdge[] {
	return db ? db.supply.edges.filter(e => e.to === stageName) : [];
}

let currentUnit = $derived(db?.stages[activeStation] ? activeStation : MONO_STAGE);
let currentStageInfo = $derived(db?.stages[inspectorStage]);
let currentDestinations = $derived.by(() => {
	if (!db) return [];
	const { bulk, edges, pipes } = db.transport;
	const names = [...bulk, ...edges, ...pipes].filter(e => e.source === inspectorStage && e.target !== inspectorStage).map(e => (e.target === "流体储罐" || e.target === "副产流体回收" ? "流体回收" : e.target));
	return Array.from(new Set(names));
});
let currentRigs = $derived(db && graphs ? stageRigs(db, graphs, inspectorStage) : []);
let currentGuide = $derived(stepOfStage(inspectorStage));
let currentStageSupply = $derived(stageSupplyEdges(inspectorStage));
let currentStageSupplyNames = $derived(Array.from(new Set(currentStageSupply.map(e => e.name))));
let currentStageSupplyTargets = $derived(Array.from(new Set(currentStageSupply.map(e => e.target))));

/** Stages whose card gained a shared rule come first, as in the v2 sheet. */
let cardOrder = $derived.by(() => {
	if (!db) return [];
	return Array.from(new Set([...db.transport.rules.map(r => r.stage), STOCK_STAGE, ...Object.keys(db.stages)]));
});

function sharedRule(stageName: string) {
	return db?.transport.rules.find(r => r.stage === stageName);
}

let homeModel = $derived(db && graphs?.home ? buildHomeGraph(db, graphs.home) : undefined);
let unitModel = $derived(db && graphs?.[currentUnit] ? buildUnitGraph(db, graphs[currentUnit], currentUnit) : undefined);

/** Sub-page of a stage: the blueprint by default, or one of its step-by-step pages. */
let unitPart = $derived.by(() => {
	if (RARE_LINES[currentUnit] && Object.hasOwn(RARE_LINES[currentUnit].desc, route.param2)) return route.param2;
	if (currentUnit === PS_STAGE && route.param2 === "药剂自补") return route.param2;
	return "";
});
let unitParts = $derived(RARE_LINES[currentUnit] ? Object.keys(RARE_LINES[currentUnit].desc) : currentUnit === PS_STAGE ? ["药剂自补"] : []);

let activeModel = $derived(route.view === "home" ? homeModel : route.view === "unit" && !unitPart ? unitModel : undefined);
/** A stage card keeps the stage inspector; clicking ME接口, machines, subnet, or edges opens GraphInspector. */
let pickIsStage = $derived(pick != null && "node" in pick && (route.view === "home" ? Boolean(db?.stages[pick.node.id]) : pick.node.id === currentUnit));

function pickOnHome(next: GraphPick) {
	pick = next;
	if (next && "node" in next && db?.stages[next.node.id]) previewStage(next.node.id, true);
}

function hoverOnHome(node: GraphNode | null) {
	if (node && db?.stages[node.id] && !pick) previewStage(node.id);
	else clearTimeout(hoverTimer);
}

// Deep links such as #unit/特殊处理/提铟/硫酸浸出 or #unit/电解/工序/mono:51330 select the matching machine on the blueprint.
$effect(() => {
	if (route.view !== "unit" || unitPart || !route.param2 || !unitModel) return;
	const url = ["unit", route.param1, route.param2, route.param3, route.param4].filter(Boolean).join("/");
	const plan = route.param2 === "接线" ? db?.stages[currentUnit]?.network.reactors?.[Number(route.param3) - 1] : undefined;
	const recipeRef = route.param2 === "工序" ? route.param3 : "";
	const node = unitModel.nodes.find(n => (plan ? n.id === plan.device : recipeRef ? Boolean(n.refs?.includes(recipeRef)) : n.url === url || n.urls?.includes(url)));
	if (!node) return;
	pick = { node };
	if ((plan || recipeRef) && window.matchMedia("(max-width: 1023px)").matches) tick().then(() => asideEl?.scrollIntoView({ block: "start" }));
});

// The inspector can be scrolled far down on a multi-recipe machine.
$effect(() => {
	if (pick) asideEl?.scrollTo({ top: 0, behavior: "instant" });
});

let supplyModeNames = $derived(db ? Object.keys(db.supply.modes) : []);
let ruleCardCount = $derived(db ? Object.values(db.stages).filter(s => s.rule).length : 0);

// Clicking the backdrop (the dialog element itself, outside its padded content) closes the modal; Esc is native.
$effect(() => {
	const dialog = filesDialog;
	if (!dialog) return;
	const onBackdropClick = (event: MouseEvent) => {
		if (event.target === dialog) dialog.close();
	};
	dialog.addEventListener("click", onBackdropClick);
	return () => dialog.removeEventListener("click", onBackdropClick);
});

$effect(() => {
	if (route.view !== "cards" || !route.param1 || !db) return;
	const id = `card-${route.param1}`;
	tick().then(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
});

let unitRelatedOres = $derived(db ? db.routes.raw.filter(r => r.paths.some(p => p.includes(currentUnit))) : []);
</script>

<div bind:this={rootEl} class="luv-root flex flex-col gap-4 scroll-mt-16">
	{#if loading}
		<div class="surface-card py-20 flex flex-col items-center justify-center gap-3 text-secondary font-mono text-sm">
			<Icon name="svg-spinners--ring-resize" size={26} />
			<span>正在载入拓扑数据…</span>
		</div>
	{:else if loadError || !db}
		<div class="surface-card py-16 flex flex-col items-center justify-center gap-3 text-center">
			<p class="text-danger font-mono text-sm">加载拓扑数据失败：{loadError}</p>
			<button type="button" class="btn-outline text-xs" onclick={loadTopology}>重试</button>
		</div>
	{:else}
		<!-- Workbench Navigation Strip -->
		<nav aria-label="工艺拓扑视图切换" class="flex flex-wrap items-center justify-between gap-2 border-b border-shadow pb-3">
			<div class="flex flex-wrap items-center gap-1.5 font-mono text-xs sm:text-sm">
				{#each TABS as tab}
					{@const href = tab.key === "unit" ? `#unit/${currentUnit}` : `#${tab.key}`}
					{@const isHere = route.view === tab.key}
					<a
						{href}
						aria-current={isHere ? "page" : undefined}
						class="inline-flex items-center gap-1.5 px-3 py-1.5 border transition-colors"
						class:border-primary={isHere}
						class:bg-primary={isHere}
						class:text-background={isHere}
						class:border-shadow={!isHere}
						class:bg-block={!isHere}
						class:text-primary={!isHere}
						class:hover:border-primary={!isHere}
					>
						<Icon name={tab.icon} size={14} />
						<span>{tab.label}</span>
					</a>
				{/each}
			</div>

			<div class="flex items-center gap-2.5 text-xs font-mono text-secondary">
				<span class="hidden sm:inline">GTNH 2.9.0 · {Object.keys(db.stages).length} 环节 · {db.routes.raw.length} 粗矿</span>
				{#if route.view !== "guide"}
					<button type="button" class="btn-outline text-xs lg:hidden" onclick={() => asideEl?.scrollIntoView({ block: "start" })}>
						<span>{route.view === "supply" ? "原料索引" : route.view === "links" ? "接线说明" : "详情"} ↓</span>
					</button>
				{/if}
				<button type="button" class="btn-outline text-xs" onclick={() => filesDialog?.showModal()}>
					<Icon name="lucide--download" size={14} />
					<span>图纸与下载</span>
				</button>
			</div>
		</nav>

		{#if route.view === "guide" && graphs}
			<GuideView {db} {graphs} stepId={route.param1} view={route.param2} copied={copiedStage} oncopy={copyRule} onnotify={notify} />
		{:else}
			<!-- Main Two-Column Workbench -->
			<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
				<!-- Left Board -->
				<section aria-label="拓扑画布" class="luv-board border border-shadow bg-block/35 min-w-0">
					{#if route.view === "home"}
						<!-- 环节总图 -->
						<div class="p-4 border-b border-shadow flex flex-wrap items-center gap-2 bg-block/50">
							<h2 class="text-base font-bold">统一投料与互斥分拣</h2>
							<span class="grow"></span>
							<span class="text-xs font-mono text-accent">跨环节物品统一走主网</span>
							<a href="#guide" class="btn-solid text-xs">一步步搭建</a>
							<a href="/works/luv-ae/retrofit.md" download class="btn-outline text-xs">施工手册 ↓</a>
							<a href="#cards" class="btn-outline text-xs">查看矿典过滤卡</a>
						</div>

						{#if homeModel}
							<BlueprintGraph
								model={homeModel}
								label="矿处总图"
								pickedNode={pick && "node" in pick ? pick.node.id : ""}
								pickedEdge={pick && "edge" in pick ? pick.index : -1}
								onpick={pickOnHome}
								onhover={hoverOnHome}
								hint="点环节查看连线，再点进入子图。绿色表示物品分拣，橙色表示主网只读取料，紫色表示固体补库，蓝色表示独立流体管道。点连线查看明细。"
							/>
						{/if}

						<div class="px-3 py-2 border-t border-shadow flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-secondary">
							<span>行 · 工艺分区</span>
							{#each LANE_TITLES as lane, laneIdx}
								<span class="inline-flex items-center gap-1.5"><i class={`luv-lane-dot luv-lane-dot-${laneIdx}`} aria-hidden="true"></i>{lane}</span>
							{/each}
						</div>
					{:else if route.view === "unit"}
						<!-- 环节子图 -->
						<div class="p-4 border-b border-shadow flex flex-col gap-2.5 bg-block/50">
							<div class="flex flex-wrap items-center gap-2.5">
								<h2 class="text-base font-bold">环节子图</h2>
								<select aria-label="选择环节" value={currentUnit} onchange={e => (window.location.hash = `unit/${(e.currentTarget as HTMLSelectElement).value}`)} class="border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary focus:border-primary outline-none">
									{#each Object.keys(db.stages) as k}
										<option value={k}>{k}</option>
									{/each}
								</select>
								<span class="grow"></span>
								<a href={`#links/全部/${currentUnit}`} class="btn-outline text-xs">全部连线</a>
								<a href="#home" class="btn-outline text-xs">返回总图</a>
							</div>

							{#if unitParts.length > 0}
								<div class="flex flex-wrap items-center gap-1.5 font-mono text-xs">
									<a href={`#unit/${currentUnit}`} class="btn-tag" class:btn-tag-active={!unitPart}>拓扑子图</a>
									<span class="text-secondary px-1" aria-hidden="true">｜</span>
									<span class="text-secondary">分步工序</span>
									{#each unitParts as tabKey}
										<a href={`#unit/${currentUnit}/${tabKey}`} class="btn-tag" class:btn-tag-active={unitPart === tabKey}>{tabKey}</a>
									{/each}
								</div>
							{/if}
							{#if !unitPart && db.stages[currentUnit].network.reactors}
								<div class="flex flex-wrap gap-1.5 text-xs items-center">
									<span class="text-secondary">{currentUnit === MONO_STAGE ? "同机回流与染色" : "复用设备与电路分组"}</span>
									{#each db.stages[currentUnit].network.reactors ?? [] as plan, i}
										{@const deviceLabel = plan.device.replace(/^[^-]+-/, "").replace(/-(\d+)号$/, " $1 号")}
										{@const circuitLabel =
											plan.controller != null
												? `${String(plan.controller).padStart(2, "0")} 号电路`
												: plan.groups
														.filter(g => g.circuit != null)
														.map(g => `${g.paint !== "无色" ? `${g.paint[0]} ` : ""}${String(g.circuit).padStart(2, "0")}`)
														.join(" / ")}
										<a
											href={`#unit/${currentUnit}/接线/${i + 1}`}
											class="btn-tag text-xs"
											class:btn-tag-active={pick && "node" in pick && pick.node.id === plan.device}
											onclick={() => {
												const node = unitModel?.nodes.find(n => n.id === plan.device);
												if (node) pick = { node };
												if (route.param2 === "接线" && route.param3 === String(i + 1) && window.matchMedia("(max-width: 1023px)").matches) tick().then(() => asideEl?.scrollIntoView({ block: "start" }));
											}}
										>
											{displayName(deviceLabel)} · {circuitLabel}
										</a>
									{/each}
								</div>
							{/if}
						</div>

						{#if unitPart && currentUnit === PS_STAGE}
							<div class="p-4 sm:p-5">
								<ReagentGraph ps={db.ps} stage={db.stages[PS_STAGE]} stageEdges={stageSupplyEdges(PS_STAGE)} selected={route.param3} />
							</div>
						{:else if unitPart}
							<RareEarthView stageName={currentUnit} flow={currentUnit === MONO_STAGE ? db.mono : db.bast} {db} page={unitPart} focusGroup={route.param3} focusRecipe={route.param4} />
						{:else if unitModel}
							<BlueprintGraph
								model={unitModel}
								label={`${currentUnit}内部拓扑`}
								pickedNode={pick && "node" in pick ? pick.node.id : ""}
								pickedEdge={pick && "edge" in pick ? pick.index : -1}
								onpick={next => (pick = next)}
								hint={db.stages[currentUnit].network.itemSubnet ? "↻ 标记本机出液接回本机。点回流线查看每批用量，点多电路设备查看分组与电路，点子网枢纽查看分区存储与发信器门控。" : "同功能并机共用一个节点。ME接口只有一个去向时直接送入，分流时按箭头标注过滤。点 ME接口或连线查看物料明细。"}
							/>

							{#if unitRelatedOres.length > 0}
								<div class="p-4 flex flex-col gap-2 border-t border-shadow">
									<h4 class="text-sm font-bold">相关粗矿 · {unitRelatedOres.length} 种</h4>
									<div class="flex flex-wrap gap-1.5">
										{#each unitRelatedOres.slice(0, 14) as ore}
											<a href={`#ore/${ore.tag}`} class="btn-tag text-xs font-mono">
												{displayName(ore.name)}
											</a>
										{/each}
									</div>
									{#if unitRelatedOres.length > 14}
										<a href="#ore" class="text-xs font-mono text-link link self-start mt-1">查看所有粗矿 →</a>
									{/if}
								</div>
							{/if}
						{/if}
					{:else if route.view === "supply"}
						<SupplyView {db} filterKey={route.param1} filterStage={route.param2} />
					{:else if route.view === "links"}
						<LinksView {db} mode={route.param1} stageFilter={route.param2} />
					{:else if route.view === "ore"}
						<OreTraceView {db} selectedOre={activeOre} onSelectStage={s => (inspectorStage = s)} />
					{:else if route.view === "cards"}
						<!-- 矿典过滤卡 -->
						<div class="p-4 border-b border-shadow flex flex-wrap items-center gap-2 bg-block/50">
							<h2 class="text-base font-bold">矿典过滤卡与分区规则</h2>
							<span class="grow"></span>
							<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{ruleCardCount} 张矿典过滤卡</span>
							<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">实物白名单</span>
							<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{db.transport.rules.length} 条共享规则</span>
							<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">源端缓冲</span>
						</div>

						<div class="p-4 sm:p-5 flex flex-col gap-3">
							<div class="p-3 border-l-2 border-accent bg-block/50 text-xs text-secondary leading-relaxed space-y-1">
								<p>
									跨环节分拣全部采用互斥规则，主网只写 ME存储总线优先级统一设为 0（修改或更换矿典过滤卡前，务必先断开主网侧线缆，配好后再接回）。锑、铁、钍、石英岩、辉锑矿送<a class="link" href="#cards/过硫酸钠浸洗">过硫酸钠浸洗</a>；粗铀-238 走常规主线；洗净的锡矿石与洗净的锡石矿石进<a
										class="link"
										href="#cards/筛矿"
										>筛矿</a
									>（均 35% 副产锆粉）。
								</p>
								<p>洗净的沥青铀、晶质铀、红石、钽铁矿与镍矿石（磨洗磨离取铂金属粉），粉碎的深渊铁、钚-239、稀土（I/III）与 12 种稀土世界特产矿石（磨磨离跳过水洗与热离），以及石英岩与紫水晶筛矿晶体改送<a class="link" href="#cards/末段粉碎">末段粉碎</a>处理。</p>
								<p>沥青铀矿（×5/批产晶质铀矿粉并留<a class="link" href="#cards/成品归仓">成品归仓</a>供特种陶瓷粉）与深渊铁粉（×4/批，30,720 EU/t LuV 产铁粉 ×3 + 三元金属粉 ×1）经主网回流<a class="link" href="#cards/副粉离心">副粉离心</a>二次离心；副粉离心同时兼担独居石氯甲烷与氟碳离心分铈/精矿。</p>
								<p><a class="link" href="#cards/酸氢浸洗">酸氢浸洗</a>共用氢、氢氟酸与氢氯酸三仓处理氟石（F）、铀滤渣粉、洗净的锂云母矿石（产氯化锂粉）与氟碳镧铈稀土氧化物粉；<a class="link" href="#cards/油砂处理">油砂处理</a>仅接粗油砂矿石。</p>
								<p>
									<a class="link" href="#cards/电解">电解</a> 2 号以双手动 GT 2718 接收原 9 粉、重晶石粉与 20 种稀土世界电解粉（含钇砷铜矿（Cd）粉）共 30 粉；新增<a class="link" href="#cards/脱水">脱水</a>（真空干燥炉模式 1 脱水机）分解 9 种稀土世界特产粉；<a class="link" href="#cards/特殊处理"
										>特殊处理</a
									>过滤洗净的方铅矿与闪锌矿矿石入 2 只独立箱供提铟。
								</p>
								<p><a class="link" href="#cards/成品归仓">成品归仓</a>同写入口另挂第 2 只只写 ME存储总线收末影粉末、火成岩与星尘；<a class="link" href="#cards/垃圾桶">垃圾桶</a>以主网只写总线直连销毁 10 种无用粉与全部虚恩（Runite）系列物品。</p>
							</div>
							<nav aria-label="矿典过滤卡索引" class="flex flex-wrap gap-1.5 pb-3 border-b border-dashed border-shadow">
								{#each cardOrder as stageName (stageName)}
									<a href={`#cards/${stageName}`} class="btn-tag text-xs font-mono" class:btn-tag-active={route.param1 === stageName}>{stageName}</a>
								{/each}
							</nav>

							{#each cardOrder as stageName (stageName)}
								{@const info = db.stages[stageName]}
								<article id={`card-${stageName}`} class="p-4 border border-shadow bg-background/70 flex flex-col gap-2" class:luv-target={route.param1 === stageName}>
									<div class="flex flex-wrap items-center gap-2">
										<strong class="text-base">{stageName}</strong>
										<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent">{matchLabel(info)}</span>
										<span class="grow"></span>
										<a href={`#unit/${stageName}`} class="btn-outline text-xs">查看子图</a>
									</div>
									<p class="text-xs text-secondary">{displayName(info.hint)}</p>
									{@render sharedRuleNote(stageName)}
									{#if stageName === STOCK_STAGE}
										<p class="text-xs text-secondary">
											表达式接收成品粉、宝石（排除石英岩与五档紫水晶晶体送末段粉碎）、锭（含热锭，手动处理矿物直出锭可直接归仓）与粒，已明确排除 70 种需跨环节加工、二次离心（沥青铀矿、深渊铁粉）、电解（30 粉）、脱水（9 粉）或销毁（10
											粉）的中间粉并排除全部虚恩（Runite）系列物品；晶质铀矿粉与含杂氯化镧粉保留归仓。另在同写入口 ME接口挂第 2 只只写 ME存储总线收 3 件无矿典物品。
										</p>
									{/if}

									{#if info.network.itemSubnet}
										<details class="text-xs leading-relaxed">
											<summary class="cursor-pointer text-link">子网分区与回送白名单（{info.network.itemSubnet.cells?.length ?? 3} 张分区元件）· 主网矿典过滤卡不变</summary>
											<div class="mt-2">
												<MonaziteStorage subnet={info.network.itemSubnet} {stageName} />
											</div>
										</details>
									{/if}
									{#if info.network.readItems?.length}
										<p class="text-xs leading-relaxed text-accent">独立只读 ME存储总线 · {info.network.readItems.map(displayName).join("、")}</p>
									{/if}
									{#if info.rule}
										<div class="p-3 border border-shadow bg-code-bg flex flex-col gap-2">
											<div class="flex items-center justify-between gap-2 text-xs font-mono">
												<span class="text-secondary">矿典过滤卡表达式</span>
												<button type="button" class="btn-tag text-xs" onclick={() => copyRule(stageName)}>{copiedStage === stageName ? "已复制 ✓" : "复制整行"}</button>
											</div>
											<pre class="font-mono text-xs text-info whitespace-pre-wrap break-all leading-relaxed">{info.rule}</pre>
										</div>
									{/if}
									{#if info.samples.length > 0}
										<div class="p-3 border border-shadow bg-block/50 flex flex-col gap-1.5">
											<span class="text-xs font-mono text-secondary">{info.rule ? "附加实物白名单 · 第 2 只主网只写 ME存储总线（同贴成品归仓写入口 ME接口，优先级 0）" : "实物白名单"}</span>
											{#if info.rule}
												<p class="text-xs text-secondary leading-relaxed">以下物品没有矿典标签，矿典过滤卡无法匹配；需在同一空白写入口 ME接口旁加挂第 2 只主网只写 ME存储总线做精确实物白名单。</p>
											{/if}
											<div class="flex flex-wrap gap-1.5">
												{#each info.samples as sample}
													<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{displayName(sample)}</span>
												{/each}
											</div>
										</div>
									{/if}
									{#if !info.rule && !info.samples.length}
										<p class="text-xs text-secondary p-2.5 border-l-2 border-accent bg-block/50">源端留存。不要接无过滤的 ME存储总线。</p>
									{/if}
								</article>
							{/each}
						</div>
					{/if}
				</section>

				<!-- Right Inspector Sidebar -->
				<aside bind:this={asideEl} aria-label={route.view === "supply" ? "原料索引" : route.view === "links" ? "接线说明" : "环节详情"} class="border border-shadow bg-block/45 p-4 flex flex-col gap-4 scroll-mt-16 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto overscroll-contain">
					{#if route.view === "supply"}
						<!-- 原料索引 -->
						<div class="flex items-center justify-between gap-2">
							<h3 class="text-base font-bold">原料索引</h3>
							<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent"> {db.supply.materials.length} 种 </span>
						</div>
						<p class="text-xs text-secondary leading-relaxed">点原料筛选去向，点接收工序查看配方。列表中均为外部网络常供输入，数量为单批总投入；一次性首充闭环物不从外部拉取。</p>

						{#each ["固体", "液体", "气体"] as form}
							{@const mats = db.supply.materials.filter(m => m.form === form)}
							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">
									{form} <span class="text-weak">({mats.length})</span>
								</h4>
								<div class="flex flex-wrap gap-1.5">
									{#each mats as mat}
										<a href={`#supply/${mat.name}`} class="btn-tag text-xs font-mono" class:btn-tag-active={route.param1 === mat.name}>
											{displayName(mat.name)}
										</a>
									{/each}
								</div>
							</div>
						{/each}

						<div class="pt-3 border-t border-dashed border-shadow flex flex-col gap-1.5 text-xs">
							{#each supplyModeNames as m, idx}
								<div class="flex items-center gap-2">
									<span class={`px-1.5 py-0.5 font-mono text-[0.7rem] mode-badge-${idx}`}>{m}</span>
									<span class="text-secondary">{db.supply.modes[m]}</span>
								</div>
							{/each}
						</div>
					{:else if route.view === "links"}
						<!-- 接线说明 -->
						<h3 class="text-base font-bold">怎样接管和送物</h3>
						<p class="p-3 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">左侧是发送端，右侧是接收端。产量按发送端的一批计算，用量按接收端的一批计算。多去向共享同一批产出。</p>
						<h4 class="text-xs font-mono font-bold text-secondary">流体管道</h4>
						<p class="text-xs text-secondary leading-relaxed">输出仓 → 对应流体的缓冲罐 → 目标输入仓。每种流体单独输送，回流管设单向。氯甲烷每批产 400 L，攒满 1,000 L 再电解。</p>
						<h4 class="text-xs font-mono font-bold text-secondary">物品分拣</h4>
						<p class="text-xs text-secondary leading-relaxed">跨环节物品统一经分拣主网，同种粉去向固定。成品归仓通过单独的只读 ME存储总线向主网开放 {db.stages[STOCK_STAGE].network.readItems?.length ?? 11} 种配方固体。物品导管限环节内部使用，满仓在源端等待。</p>
						<div class="flex flex-wrap gap-1.5">
							<a href="#cards" class="btn-tag text-xs font-mono">复用矿典过滤卡</a>
							<a href="#supply" class="btn-tag text-xs font-mono">所有外供</a>
							{#if db.stages[route.param2]}
								<a href={`#unit/${route.param2}`} class="btn-tag text-xs font-mono">打开{route.param2}</a>
							{/if}
						</div>
						<p class="pt-3 border-t border-dashed border-shadow text-xs text-secondary leading-relaxed">一项配方有多种产物时，每个产出槽单独列出。共用筛选机的两条钐沉淀粉路线使用同一批量规则。</p>
					{:else if pick && activeModel && !pickIsStage}
						<GraphInspector {db} model={activeModel} {pick} onpick={next => (pick = next)} focusUrl={[route.view, route.param1, route.param2, route.param3, route.param4].filter(Boolean).join("/")} focusRef={route.view === "unit" && route.param2 === "工序" ? route.param3 : ""} />
					{:else if currentStageInfo}
						<!-- 环节详情 -->
						<div class="flex items-center justify-between gap-2 text-xs font-mono">
							<span class="text-accent font-semibold">{inspectorStage === "异常检查" ? "源端缓冲" : "ME接口"}</span>
							<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">{matchLabel(currentStageInfo)}</span>
						</div>

						<h3 class="text-xl font-bold leading-snug">{inspectorStage}</h3>

						<p class="p-3 border-l-2 border-accent bg-background/70 text-xs sm:text-sm text-secondary leading-relaxed">
							{displayName(currentStageInfo.note)}
						</p>

						{#if !RARE_LINES[inspectorStage] && inspectorStage !== INDIUM_STAGE && inspectorStage !== ELECTRO_STAGE && currentStageInfo.setup}
							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">
									{inspectorStage === PS_STAGE ? "浸洗工序" : "加工设置"}
								</h4>
								<SetupBadge setup={currentStageInfo.setup} detailed={true} />
							</div>
						{/if}

						{#if route.view !== "unit"}
							<a href={`#unit/${inspectorStage}`} class="btn-solid justify-center text-xs"> 展开环节子图 → </a>
						{/if}

						{#if currentGuide}
							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">设备结构 · 3D</h4>
								{#if currentRigs.length}
									<div class="grid grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
										{#each currentRigs as rig (rig.device)}
											<a href={`#guide/${currentGuide.id}/${rig.device}`} class="flex items-center gap-2 p-1.5 border border-shadow bg-background hover:border-primary text-xs leading-tight">
												<BlockIcon tex={structureDef(rig.structure).face[0]} size={24} />
												<span class="min-w-0 wrap-anywhere">{displayName(rig.device.split("-").slice(1).join(" "))}</span>
											</a>
										{/each}
									</div>
								{/if}
								<a href={`#guide/${currentGuide.id}`} class="text-xs font-mono text-link link self-start">搭建教程 · {currentGuide.title} →</a>
							</div>
						{/if}

						<div class="flex flex-col gap-1.5">
							<h4 class="text-xs font-mono font-bold text-secondary">主网与子网</h4>
							{#if inspectorStage === "异常检查"}
								<p class="text-xs text-secondary leading-relaxed">投料箱经 ME输入总线送入主网。异常检查只保留源端缓冲，不接收主网写入，不设无过滤的 ME存储总线。</p>
							{:else}
								{@const net = currentStageInfo.network}
								<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-2.5 border border-shadow bg-background text-xs">
									<dt class="font-mono text-secondary">接口</dt>
									<dd>{displayName(net.port)}</dd>
									<dt class="font-mono text-secondary">子网</dt>
									<dd>{displayName(net.subnet)}</dd>
									<dt class="font-mono text-secondary">机器</dt>
									<dd>{displayName(net.machine)}</dd>
									{#if net.itemSubnet}
										{@const cellCount = net.itemSubnet.cells?.length ?? 3}
										<dt class="font-mono text-secondary">缓存</dt>
										<dd class="leading-relaxed">1 台 ME驱动器接{inspectorStage}子网，插 {cellCount} 张 16k 分区存储元件（多物品元件配均等分配卡）；进料空白 ME接口留空。</dd>
										{#if net.itemSubnet.gate}
											<dt class="font-mono text-secondary">门控</dt>
											<dd class="leading-relaxed text-warning">ME标准发信器：{displayName(net.itemSubnet.gate.item)} ≥ {formatCount(net.itemSubnet.gate.threshold)} 份暂停{displayName(net.itemSubnet.gate.target ?? net.itemSubnet.gate.device ?? "加料")}</dd>
										{/if}
										<dt class="font-mono text-secondary">频道</dt>
										<dd>子网 {net.itemSubnet.channels}{net.itemSubnet.terminalChannels ? `（含终端 ${net.itemSubnet.terminalChannels}）` : ""} · 主网 {net.itemSubnet.mainChannels}{net.itemSubnet.controller ? ` · ${net.itemSubnet.controller}` : ""}</dd>
									{:else}
										{#if net.storage}
											<dt class="font-mono text-secondary">缓存</dt>
											<dd class="leading-relaxed">{displayName(net.storage)}</dd>
										{/if}
										{#if net.subnetChannels || net.mainChannels != null}
											<dt class="font-mono text-secondary">频道</dt>
											<dd>{[net.subnetChannels ? `子网 ${net.subnetChannels}` : "", net.mainChannels != null ? `主网 ${net.mainChannels}` : ""].filter(Boolean).join(" · ")}</dd>
										{/if}
									{/if}
									{#if net.parallel}
										<dt class="font-mono text-secondary">并行</dt>
										<dd>{net.parallel.join("、")} 号</dd>
									{/if}
									{#if net.readItems?.length}
										<dt class="font-mono text-secondary">只读口</dt>
										<dd>{net.readItems.map(displayName).join("、")}</dd>
									{/if}
									{#if net.split}
										<dt class="font-mono text-secondary">分流</dt>
										<dd class="leading-relaxed">
											{Object.entries(net.split)
												.map(([k, v]) => `${k}：${v.map(displayName).join("、")}`)
												.join("；")}
										</dd>
									{/if}
								</dl>
								{#if net.note}
									<p class="text-xs text-warning leading-relaxed">{displayName(net.note)}</p>
								{/if}
								{#if net.itemSubnet && route.view === "unit" && !unitPart}
									{@const hub = unitModel?.nodes.find(n => n.id === "subnet")}
									{#if hub}
										<button type="button" class="btn-outline justify-center text-xs" onclick={() => (pick = { node: hub })}>子网接线与分区白名单 →</button>
									{/if}
								{/if}
								{@render sharedRuleNote(inspectorStage)}
								<a href={`#links/全部/${inspectorStage}`} class="text-xs font-mono text-link link self-start">查看本环节全部连线 ↗</a>
							{/if}
						</div>

						{#if currentDestinations.length > 0}
							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">产物去向</h4>
								<div class="flex flex-wrap gap-1.5">
									{#each currentDestinations as destination}
										{#if db.stages[destination]}
											<a href={`#unit/${destination}`} class="btn-tag text-xs font-mono">{destination}</a>
										{:else if destination === HUB_NAME}
											<a href="#home" class="btn-tag text-xs font-mono">{destination}</a>
										{:else}
											<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{destination}</span>
										{/if}
									{/each}
								</div>
							</div>
						{/if}

						{#if RARE_LINES[inspectorStage]}
							{@const lineMeta = RARE_LINES[inspectorStage]}
							{#if route.view !== "unit"}
								<div class="flex flex-wrap gap-1.5">
									{#each Object.keys(lineMeta.desc) as k}
										<a href={`#unit/${inspectorStage}/${k}`} class="btn-tag text-xs font-mono">{k}</a>
									{/each}
								</div>
							{/if}

							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">稀土分离</h4>
								{#each lineMeta.elements as [src, out, target]}
									<a href={target.startsWith("unit/") ? `#${target}` : `#unit/${inspectorStage}/${target}`} class="px-2.5 py-2 border border-shadow bg-background hover:border-primary transition-colors flex items-center justify-between gap-2 text-xs">
										<span class="text-secondary">{src}</span>
										<strong class="font-medium text-primary">→ {out}</strong>
										<span class="font-mono text-link">↗</span>
									</a>
								{/each}
							</div>

							<div class="flex flex-col gap-1.5">
								<h4 class="text-xs font-mono font-bold text-secondary">另一种稀土泥浆</h4>
								<a href={`#unit/${lineMeta.other}`} class="btn-tag text-xs font-mono self-start">
									{lineMeta.other}
								</a>
							</div>
						{/if}

						{#if currentStageSupply.length > 0}
							<div class="pt-3 border-t border-dashed border-shadow flex flex-col gap-2 text-xs">
								<div class="flex items-center gap-2">
									<a href="#supply" class="font-mono font-semibold supply-text link">外部网络</a>
									<span class="font-mono text-secondary">{currentStageSupplyNames.length} 种</span>
									<span class="grow"></span>
									<a href={`#supply/环节/${inspectorStage}`} class="font-mono supply-text link">逐项查看 ↗</a>
								</div>

								{#if currentStageSupply.length > 6}
									<details>
										<summary class="cursor-pointer font-mono text-link">查看 {currentStageSupplyTargets.length} 道用料工序</summary>
										<div class="mt-2">{@render supplyRows()}</div>
									</details>
								{:else}
									{@render supplyRows()}
								{/if}
							</div>
						{/if}

						<div class="pt-3 border-t border-dashed border-shadow flex flex-col gap-2">
							<details>
								<summary class="cursor-pointer text-xs font-mono text-link">{currentStageInfo.method}</summary>
								<div class="mt-2 flex flex-col gap-2">
									{#if currentStageInfo.rule}
										<div class="p-2.5 border border-shadow bg-code-bg flex flex-col gap-2">
											<div class="flex items-center justify-between text-xs font-mono">
												<span class="text-secondary">矿典过滤卡表达式</span>
												<button type="button" class="btn-tag text-xs" onclick={() => copyRule(inspectorStage)}>{copiedStage === inspectorStage ? "已复制 ✓" : "复制整行"}</button>
											</div>
											<pre class="font-mono text-xs text-info whitespace-pre-wrap break-all">{currentStageInfo.rule}</pre>
										</div>
									{/if}
									{#if currentStageInfo.samples.length > 0}
										<div class="flex flex-col gap-1.5">
											{#if currentStageInfo.rule}
												<span class="text-xs text-secondary">附加无矿典实物白名单（第 2 只主网只写 ME存储总线，同贴写入口 ME接口）：</span>
											{/if}
											<div class="flex flex-wrap gap-1.5">
												{#each currentStageInfo.samples as s}
													<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{displayName(s)}</span>
												{/each}
											</div>
										</div>
									{/if}
									{#if !currentStageInfo.rule && !currentStageInfo.samples.length}
										<p class="text-xs text-secondary">源端留存。不要接无过滤的 ME存储总线。</p>
									{/if}
								</div>
							</details>

							{#if inspectorStage === PS_STAGE}
								<a href={`#${PS_REAGENT_PATH}`} class="btn-solid justify-center text-xs mt-1"> 打开药剂自补子图 → </a>
								<p class="text-xs text-secondary">电解制氧的氧 100% 内供制酸，中和水首充 36,000 L 后 1/2 号釜闭环循环；两台电解机副产氢全部直排流体回收（氢）。</p>
							{/if}
						</div>
					{/if}
				</aside>
			</div>
		{/if}
	{/if}
</div>

{#snippet sharedRuleNote(stageName: string)}
	{@const shared = sharedRule(stageName)}
	{#if shared}
		<div class="p-2.5 border border-dashed border-accent/50 bg-accent/10 text-xs flex flex-col gap-1">
			<strong class="font-semibold text-accent">共享规则 · 已合并到本环节矿典过滤卡</strong>
			<span class="text-secondary leading-relaxed">{shared.items.map(displayName).join("、")}</span>
		</div>
	{/if}
{/snippet}

{#snippet supplyRows()}
	{#if db}
		<div class="flex flex-col divide-y divide-shadow/60">
			{#each currentStageSupplyTargets as key}
				{@const node = db.supply.nodes[key]}
				{@const mats = currentStageSupply.filter(e => e.target === key)}
				<div class="py-1.5 flex items-baseline justify-between gap-2">
					<span class="min-w-0">
						{#each mats as m, mi}
							{#if mi > 0}
								、
							{/if}
							<a href={`#supply/${m.name}`} class="supply-text link">{displayName(m.name)}{m.form === "固体" ? "（经主网）" : ""}</a>
						{/each}
					</span>
					<span class="text-secondary shrink-0" aria-hidden="true">→</span>
					<a href={`#${node.url}`} class="text-accent link shrink-0 text-right">{node.task}</a>
				</div>
			{/each}
		</div>
	{/if}
{/snippet}

<!-- Downloads Modal -->
<dialog bind:this={filesDialog} aria-labelledby="luv-files-title" class="luv-dialog border border-primary bg-background text-primary w-[min(480px,92vw)] m-auto shadow-xl">
	<div class="p-5">
		<div class="flex items-center justify-between gap-2 pb-3 border-b border-dashed border-shadow">
			<h3 id="luv-files-title" class="text-base font-bold">图纸与配置</h3>
			<button type="button" class="btn-outline text-xs" onclick={() => filesDialog?.close()}>关闭</button>
		</div>
		<p class="text-xs text-secondary my-3">可下载施工手册、矿典过滤卡和配置表，或在新窗口查看简明总览。</p>
		<div class="flex flex-col divide-y divide-shadow/70 text-sm">
			{#each DOWNLOAD_FILES as item}
				<a href={item.file} target={item.openNewTab ? "_blank" : undefined} rel={item.openNewTab ? "noopener noreferrer" : undefined} download={item.openNewTab ? undefined : true} class="py-2.5 px-1 flex items-center justify-between hover:text-link transition-colors">
					<span>{item.label}</span>
					<span class="font-mono text-xs text-secondary">{item.ext} {item.openNewTab ? "↗" : "↓"}</span>
				</a>
			{/each}
		</div>
	</div>
</dialog>

{#if toast}
	<div role="status" class="fixed bottom-6 left-1/2 -translate-x-1/2 z-5000 px-4 py-2 text-xs font-mono bg-primary text-background shadow-md">
		{toast}
	</div>
{/if}

<style>
.luv-lane-dot {
	width: 3px;
	height: 0.875rem;
	background-color: var(--luv-ink-info);
}

.luv-lane-dot-1 {
	background-color: var(--luv-ink-accent);
}

.luv-lane-dot-2 {
	background-color: var(--luv-ink-warning);
}

.luv-lane-dot-3 {
	background-color: var(--luv-ink-pipe);
}

.luv-dialog::backdrop {
	background-color: rgba(0, 0, 0, 0.45);
}
</style>
