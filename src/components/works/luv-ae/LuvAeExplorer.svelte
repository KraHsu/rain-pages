<script lang="ts">
import { onMount, tick } from "svelte";
import "./luv-ae.css";
import Icon from "$components/Icon.svelte";
import SetupBadge from "./SetupBadge.svelte";
import ReagentGraph from "./ReagentGraph.svelte";
import RareEarthView from "./RareEarthView.svelte";
import OreTraceView from "./OreTraceView.svelte";
import SupplyView from "./SupplyView.svelte";
import { BAST_STAGE, DOWNLOAD_FILES, HUB_NAME, LANE_TITLES, MONO_STAGE, PS_REAGENT_PATH, PS_STAGE, RARE_LINES, TABS, formatCount, formatPriority, parseHash, type ParsedRoute, type RouteItem, type SupplyEdge, type TopologyData } from "$lib/luv-ae";

let db = $state.raw<TopologyData>();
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
		notify(`已复制 ${stageName} 矿典规则`);
		copiedStage = stageName;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copiedStage = ""), 1600);
	} catch {
		notify("剪贴板写入失败");
	}
}

function applyHash(data: TopologyData, rawHash: string) {
	const parsed = parseHash(rawHash);
	const prev = route;
	route = parsed;
	clearTimeout(hoverTimer);

	// A new screen starts at its top; links that target something inside a screen handle their own scrolling.
	const sameScreen = prev.view === parsed.view && prev.param1 === parsed.param1 && prev.param2 === parsed.param2;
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
		inspectorStage = parsed.param1 && data.stages[parsed.param1] ? parsed.param1 : "洗净矿专存";
	} else if (parsed.view === "ore") {
		const target = parsed.param1;
		const items = data.routes.items as Record<number, RouteItem>;
		const allIds = Array.from(new Set([...data.routes.raw.map(r => r.item), ...data.routes.lookup]));
		let found = target ? data.routes.raw.find(o => o.tag === target)?.item : undefined;
		if (target && found == null) {
			found = allIds.find(id => items[id]?.tag === target || items[id]?.id === target);
		}
		if (found != null) activeOre = found;
	}
}

async function loadTopology() {
	loading = true;
	loadError = "";
	try {
		const res = await fetch("/works/luv-ae/topology.json");
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const data = (await res.json()) as TopologyData;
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

function uniqueTargetsCount(edges: SupplyEdge[]): number {
	return new Set(edges.map(e => e.target)).size;
}

let currentUnit = $derived(db?.stages[activeStation] ? activeStation : MONO_STAGE);
let currentStageInfo = $derived(db?.stages[inspectorStage]);
let currentStageOutEdges = $derived(db ? db.routes.edges.filter(e => e.from === inspectorStage) : []);
let currentStageSupply = $derived(stageSupplyEdges(inspectorStage));
let currentStageSupplyNames = $derived(Array.from(new Set(currentStageSupply.map(e => e.name))));
let currentStageSupplyTargets = $derived(Array.from(new Set(currentStageSupply.map(e => e.target))));

let cardOrder = $derived.by(() => {
	if (!db) return [];
	return Array.from(new Set(["洗净矿专存", "热力离心", "筛矿", "末段粉碎", MONO_STAGE, ...Object.keys(db.stages)]));
});

let supplyModeNames = $derived(db ? Object.keys(db.supply.modes) : []);
let ruleCardCount = $derived(db ? Object.values(db.stages).filter(s => s.rule).length : 0);

/** Neighbours of the active stage on the overview: what feeds it and where its products go. */
let relations = $derived.by(() => {
	const up = new Set<string>();
	const down = new Set<string>();
	for (const edge of db?.routes.edges ?? []) {
		if (edge.to === activeStation) up.add(edge.from);
		if (edge.from === activeStation) down.add(edge.to);
	}
	return { up, down };
});

function relationOf(stageName: string): "up" | "down" | "both" | undefined {
	if (stageName === activeStation) return undefined;
	const isUp = relations.up.has(stageName);
	const isDown = relations.down.has(stageName);
	return isUp && isDown ? "both" : isUp ? "up" : isDown ? "down" : undefined;
}

const RELATION_LABELS = { up: "↑ 上游", down: "↓ 去向", both: "⇅ 往返" };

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

let unitSources = $derived(db ? db.routes.edges.filter(e => e.to === currentUnit) : []);
let unitDests = $derived(db ? db.routes.edges.filter(e => e.from === currentUnit) : []);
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
				<button type="button" class="btn-outline text-xs lg:hidden" onclick={() => asideEl?.scrollIntoView({ block: "start" })}>
					<span>{route.view === "supply" ? "原料索引" : "环节详情"} ↓</span>
				</button>
				<button type="button" class="btn-outline text-xs" onclick={() => filesDialog?.showModal()}>
					<Icon name="lucide--download" size={14} />
					<span>图纸与下载</span>
				</button>
			</div>
		</nav>

		<!-- Main Two-Column Workbench -->
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
			<!-- Left Board -->
			<section aria-label="拓扑画布" class="luv-board border border-shadow bg-block/35 min-w-0">
				{#if route.view === "home"}
					<!-- 环节总图 -->
					<div class="p-4 border-b border-shadow flex flex-wrap items-center gap-2 bg-block/50">
						<h2 class="text-base font-bold">统一投料与分流</h2>
						<span class="grow"></span>
						<span class="text-xs font-mono text-accent">每个环节对应一个 ME 接口</span>
						<a href="#cards" class="btn-outline text-xs">查看矿典卡</a>
					</div>

					<div class="p-3 sm:p-5 dot-paper flex flex-col gap-4">
						<div class="flex flex-col">
							<!-- Unified Source Hub -->
							<div class="flex flex-col items-center">
								<div class="px-5 py-2.5 bg-primary text-background font-bold text-sm sm:text-base flex items-center gap-3" class:luv-hub-feeds={relations.up.has(HUB_NAME)}>
									<span>统一投料</span>
									<Icon name="lucide--arrow-right" size={16} class="opacity-75" />
									<span>{HUB_NAME}</span>
								</div>
								<div class="luv-hub-rail" aria-hidden="true"></div>
							</div>

							<!-- Sort bus → lane trunks → stage ports -->
							<div class="luv-lanes">
								{#each db.lanes as lane, laneIdx}
									<section class={`luv-lane luv-lane-${laneIdx}`} aria-labelledby={`luv-lane-title-${laneIdx}`}>
										<h3 id={`luv-lane-title-${laneIdx}`} class="luv-lane-title text-xs font-mono font-bold tracking-wider">
											{LANE_TITLES[laneIdx]}
										</h3>
										<ul class="luv-ports">
											{#each lane as stageName}
												{@const info = db.stages[stageName]}
												{@const rel = relationOf(stageName)}
												<li class="luv-port">
													<a
														href={`#unit/${stageName}`}
														aria-current={activeStation === stageName ? "true" : undefined}
														data-rel={rel}
														onmouseenter={() => previewStage(stageName)}
														onmouseleave={() => clearTimeout(hoverTimer)}
														onfocus={() => previewStage(stageName, true)}
														class="luv-port-card p-2.5 sm:p-3 flex flex-col gap-1"
													>
														<span class="flex items-baseline justify-between gap-2">
															<strong class="text-sm font-bold text-primary">{stageName}</strong>
															<code class="text-[0.72rem] font-mono font-semibold" style="color: var(--lane-accent);" title="ME 存储总线分拣优先级">
																{formatPriority(info.priority)}
															</code>
														</span>
														<span class="flex items-end justify-between gap-2">
															<small class="text-xs text-secondary leading-snug">{info.hint}</small>
															{#if rel}
																<span class="luv-rel-tag text-[0.7rem] font-mono font-semibold leading-snug shrink-0">{RELATION_LABELS[rel]}</span>
															{/if}
														</span>
													</a>
												</li>
											{/each}
										</ul>
									</section>
								{/each}
							</div>
						</div>

						<!-- External Supply Bar -->
						<div class="p-2.5 luv-supply-bar flex flex-wrap items-center gap-2 text-xs">
							<a href="#supply" class="px-2.5 py-1 font-mono font-semibold supply-pill shrink-0">外部网络</a>
							<Icon name="lucide--arrow-right" size={14} class="supply-text shrink-0" />
							{#each db.supply.stages as g}
								<a href={`#supply/环节/${g}`} aria-current={activeStation === g ? "true" : undefined} class="luv-supply-stage px-2 py-1 border border-shadow bg-background hover:border-primary transition-colors font-mono text-xs supply-text"> {g} · {uniqueTargetsCount(stageSupplyEdges(g))} 道 </a>
							{/each}
						</div>

						<!-- Return Bus Banner -->
						<div class="p-2.5 text-center text-xs font-mono luv-return-bus">↩ 固体产物回到主网分拣，专线中间物留在环节内</div>

						<p class="text-center text-xs text-secondary leading-relaxed">悬停或聚焦环节可预览详情，并标出它的<span class="luv-rel-tag font-mono font-semibold"> ↑ 上游 </span>与<span class="luv-rel-tag font-mono font-semibold"> ↓ 去向</span>；点击进入环节流向。右上角数字为 ME 存储总线分拣优先级。</p>
					</div>
				{:else if route.view === "unit"}
					<!-- 环节流向 -->
					<div class="p-4 border-b border-shadow flex flex-col gap-2.5 bg-block/50">
						<div class="flex flex-wrap items-center gap-2.5">
							<h2 class="text-base font-bold">环节流向</h2>
							<select aria-label="选择环节" value={currentUnit} onchange={e => (window.location.hash = `unit/${(e.currentTarget as HTMLSelectElement).value}`)} class="border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary focus:border-primary outline-none">
								{#each Object.keys(db.stages) as k}
									<option value={k}>{k}</option>
								{/each}
							</select>
							<span class="grow"></span>
							<a href="#home" class="btn-outline text-xs">返回总图</a>
						</div>

						{#if RARE_LINES[currentUnit]}
							{@const activeTab = Object.hasOwn(RARE_LINES[currentUnit].desc, route.param2) ? route.param2 : "主线"}
							<div class="flex flex-wrap gap-1.5 font-mono text-xs">
								{#each Object.keys(RARE_LINES[currentUnit].desc) as tabKey}
									<a href={`#unit/${currentUnit}/${tabKey}`} class="btn-tag" class:btn-tag-active={activeTab === tabKey}>
										{tabKey}
									</a>
								{/each}
							</div>
						{/if}
					</div>

					{#if currentUnit === PS_STAGE}
						{@const isReagentFirst = route.param2 === "药剂自补"}
						<div class="p-4 sm:p-5 flex flex-col gap-5">
							<div class="flex flex-wrap items-center gap-2 pb-3 border-b border-dashed border-shadow">
								<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent">ME 接口</span>
								<strong class="text-base">过硫酸钠浸洗</strong>
								<span class="grow"></span>
								<a href={`#unit/${PS_STAGE}`} class="btn-tag text-xs font-mono" class:btn-tag-active={!isReagentFirst}> 投料与分流 </a>
								<a href={`#${PS_REAGENT_PATH}`} class="btn-tag text-xs font-mono" class:btn-tag-active={isReagentFirst}> 药剂自补 </a>
							</div>

							{#if isReagentFirst}
								<ReagentGraph ps={db.ps} stage={db.stages[PS_STAGE]} stageEdges={stageSupplyEdges(PS_STAGE)} selected={route.param3} />
							{/if}

							<div class="surface-card p-4 flex flex-col gap-3">
								<div class="flex flex-wrap items-center gap-2 text-xs">
									<a href="#unit/初段粉碎" class="btn-outline text-xs">初段粉碎</a>
									<span class="font-mono text-info">→</span>
									<span class="px-2 py-1 font-mono border border-accent/40 bg-accent/15 text-accent"> 过硫酸钠浸洗 · 100 L / 份 </span>
									<SetupBadge setup={db.stages[PS_STAGE].setup} />
								</div>
								<div class="flex flex-wrap gap-4 text-xs font-mono">
									<div class="flex items-center gap-1.5">
										<a href="#ore/rawOreQuartzite" class="btn-tag">石英岩</a>
										<span class="text-info">→</span>
										<a href="#unit/筛矿" class="btn-tag">筛矿</a>
									</div>
									<div class="flex items-center gap-1.5">
										<a href="#ore/rawOreStibnite" class="btn-tag">辉锑矿</a>
										<span class="text-info">→</span>
										<a href="#unit/热力离心" class="btn-tag">热力离心</a>
									</div>
									<div class="flex items-center gap-1.5">
										<span class="text-secondary">副产粉</span>
										<span class="text-info">→</span>
										<a href="#unit/成品归仓" class="btn-tag">成品归仓</a>
									</div>
								</div>
							</div>

							{#if !isReagentFirst}
								<ReagentGraph ps={db.ps} stage={db.stages[PS_STAGE]} stageEdges={stageSupplyEdges(PS_STAGE)} selected={route.param3} />
							{/if}
						</div>
					{:else if RARE_LINES[currentUnit]}
						<RareEarthView stageName={currentUnit} flow={currentUnit === MONO_STAGE ? db.mono : db.bast} supply={db.supply} page={route.param2 || "主线"} focusGroup={route.param3} focusRecipe={route.param4} />
					{:else}
						{@const stageObj = db.stages[currentUnit]}
						{@const stageSup = stageSupplyEdges(currentUnit)}
						<div class="p-4 sm:p-5 flex flex-col gap-6">
							<div class="grid grid-cols-1 @xl:grid-cols-[1fr_auto_minmax(170px,28%)_auto_1fr] gap-3 items-center">
								<!-- Upstream -->
								<div class="flex flex-col gap-2">
									<h3 class="text-xs font-mono text-secondary text-center">上游</h3>
									{#if unitSources.length === 0}
										<div class="p-3 border border-shadow bg-background text-center flex flex-col gap-1">
											<a href="#home" class="text-sm font-semibold text-link link">{HUB_NAME}</a>
											<small class="text-xs text-secondary">{stageObj.hint}</small>
										</div>
									{:else}
										{#each unitSources as edge}
											<div class="p-3 border border-shadow bg-background text-center flex flex-col gap-1">
												{#if db.stages[edge.from]}
													<a href={`#unit/${edge.from}`} class="text-sm font-semibold text-link link">{edge.from}</a>
												{:else if edge.from === HUB_NAME}
													<a href="#home" class="text-sm font-semibold text-link link">{edge.from}</a>
												{:else}
													<span class="text-sm font-semibold">{edge.from}</span>
												{/if}
												<small class="text-xs text-secondary">{edge.examples.join("、")}</small>
											</div>
										{/each}
									{/if}
									{#if stageSup.length > 0}
										<div class="p-3 border supply-box text-center flex flex-col gap-1">
											<a href={`#supply/环节/${currentUnit}`} class="text-sm font-semibold supply-text link">外部网络</a>
											<small class="text-xs text-secondary">
												{#each stageSup as e, ei}
													{#if ei > 0}
														、
													{/if}
													<a href={`#supply/${e.name}`} class="supply-text link"> {e.name} {formatCount(e.qty)} {e.form === "固体" ? "份" : "L"} </a>
												{/each}
											</small>
										</div>
									{/if}
								</div>

								<span class="text-center font-mono text-lg text-info font-bold @xl:rotate-0 rotate-90" aria-hidden="true">→</span>

								<!-- Core Stage -->
								<div class="p-4 border-2 border-accent bg-accent/10 text-center flex flex-col items-center gap-2">
									<span class="text-[0.7rem] font-mono text-accent">ME 接口</span>
									<h3 class="text-lg font-bold text-primary">{currentUnit}</h3>
									<small class="text-xs text-secondary">{stageObj.hint}</small>
									{#if stageObj.setup}
										<div class="pt-2 border-t border-dashed border-accent/40 w-full">
											<SetupBadge setup={stageObj.setup} centered={true} />
										</div>
									{/if}
								</div>

								<span class="text-center font-mono text-lg text-info font-bold @xl:rotate-0 rotate-90" aria-hidden="true">→</span>

								<!-- Downstream -->
								<div class="flex flex-col gap-2">
									<h3 class="text-xs font-mono text-secondary text-center">物料去向</h3>
									{#if unitDests.length > 0}
										{#each unitDests as edge}
											<div class="p-3 border border-shadow bg-background text-center flex flex-col gap-1">
												{#if db.stages[edge.to]}
													<a href={`#unit/${edge.to}`} class="text-sm font-semibold text-link link">{edge.to}</a>
												{:else if edge.to === HUB_NAME}
													<a href="#home" class="text-sm font-semibold text-link link">{edge.to}</a>
												{:else}
													<span class="text-sm font-semibold">{edge.to}</span>
												{/if}
												<small class="text-xs text-secondary">{edge.examples.join("、")}</small>
											</div>
										{/each}
									{:else}
										<div class="p-3 border border-shadow bg-background text-center flex flex-col gap-1">
											<span class="text-sm font-semibold text-primary">
												{currentUnit === "异常检查" ? "待检查" : currentUnit === "洗净矿专存" ? "专仓保留" : "成品库存"}
											</span>
											<small class="text-xs text-secondary">
												{currentUnit === "异常检查" ? "检查后可从统一入口投料" : stageObj.hint}
											</small>
										</div>
									{/if}
								</div>
							</div>

							{#if unitRelatedOres.length > 0}
								<div class="flex flex-col gap-2 pt-3 border-t border-dashed border-shadow">
									<h4 class="text-sm font-bold">相关粗矿 · {unitRelatedOres.length} 种</h4>
									<div class="flex flex-wrap gap-1.5">
										{#each unitRelatedOres.slice(0, 14) as ore}
											<a href={`#ore/${ore.tag}`} class="btn-tag text-xs font-mono">
												{ore.name.split(" ·")[0]}
											</a>
										{/each}
									</div>
									{#if unitRelatedOres.length > 14}
										<a href="#ore" class="text-xs font-mono text-link link self-start mt-1">查看所有粗矿 →</a>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				{:else if route.view === "supply"}
					<SupplyView {db} filterKey={route.param1} filterStage={route.param2} />
				{:else if route.view === "ore"}
					<OreTraceView {db} selectedOre={activeOre} onSelectStage={s => (inspectorStage = s)} />
				{:else if route.view === "cards"}
					<!-- 矿典卡 -->
					<div class="p-4 border-b border-shadow flex flex-wrap items-center gap-2 bg-block/50">
						<h2 class="text-base font-bold">矿典分流</h2>
						<span class="grow"></span>
						<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{ruleCardCount} 张矿典卡</span>
						<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">实物白名单</span>
						<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">异常检查</span>
					</div>

					<div class="p-4 sm:p-5 flex flex-col gap-3">
						<nav aria-label="矿典卡索引" class="flex flex-wrap gap-1.5 pb-3 border-b border-dashed border-shadow">
							{#each cardOrder as stageName (stageName)}
								<a href={`#cards/${stageName}`} class="btn-tag text-xs font-mono" class:btn-tag-active={route.param1 === stageName}>{stageName}</a>
							{/each}
						</nav>

						{#each cardOrder as stageName (stageName)}
							{@const info = db.stages[stageName]}
							<article id={`card-${stageName}`} class="p-4 border border-shadow bg-background/70 flex flex-col gap-2" class:luv-target={route.param1 === stageName}>
								<div class="flex flex-wrap items-center gap-2">
									<strong class="text-base">{stageName}</strong>
									<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent">
										{formatPriority(info.priority)}
									</span>
									<span class="grow"></span>
									<a href={`#unit/${stageName}`} class="btn-outline text-xs">查看流向</a>
								</div>
								<p class="text-xs text-secondary">{info.hint}</p>

								{#if info.rule}
									<div class="p-3 border border-shadow bg-code-bg flex flex-col gap-2">
										<div class="flex items-center justify-between gap-2 text-xs font-mono">
											<span class="text-secondary">矿典表达式</span>
											<button type="button" class="btn-tag text-xs" onclick={() => copyRule(stageName)}>{copiedStage === stageName ? "已复制 ✓" : "复制整行"}</button>
										</div>
										<pre class="font-mono text-xs text-info whitespace-pre-wrap break-all leading-relaxed">{info.rule}</pre>
									</div>
								{:else if info.samples.length > 0}
									<div class="flex flex-wrap gap-1.5">
										{#each info.samples as sample}
											<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-block">{sample}</span>
										{/each}
									</div>
								{:else}
									<p class="text-xs text-secondary p-2.5 border-l-2 border-accent bg-block/50">接收未匹配或溢出的物品。</p>
								{/if}
							</article>
						{/each}
					</div>
				{/if}
			</section>

			<!-- Right Inspector Sidebar -->
			<aside bind:this={asideEl} aria-label={route.view === "supply" ? "原料索引" : "环节详情"} class="border border-shadow bg-block/45 p-4 flex flex-col gap-4 scroll-mt-16 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto overscroll-contain">
				{#if route.view === "supply"}
					<!-- 原料索引 -->
					<div class="flex items-center justify-between gap-2">
						<h3 class="text-base font-bold">原料索引</h3>
						<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent"> {db.supply.materials.length} 种 </span>
					</div>
					<p class="text-xs text-secondary leading-relaxed">点原料筛选去向，点接收工序查看配方。数量为单批总投入，回收后只需补足缺口。</p>

					{#each ["固体", "液体", "气体"] as form}
						{@const mats = db.supply.materials.filter(m => m.form === form)}
						<div class="flex flex-col gap-1.5">
							<h4 class="text-xs font-mono font-bold text-secondary">
								{form} <span class="text-weak">({mats.length})</span>
							</h4>
							<div class="flex flex-wrap gap-1.5">
								{#each mats as mat}
									<a href={`#supply/${mat.name}`} class="btn-tag text-xs font-mono" class:btn-tag-active={route.param1 === mat.name}>
										{mat.name}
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
				{:else if currentStageInfo}
					<!-- 环节详情 -->
					<div class="flex items-center justify-between gap-2 text-xs font-mono">
						<span class="text-accent font-semibold">ME 接口</span>
						<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent"> 优先级 {formatPriority(currentStageInfo.priority)} </span>
					</div>

					<h3 class="text-xl font-bold leading-snug">{inspectorStage}</h3>

					<p class="p-3 border-l-2 border-accent bg-background/70 text-xs sm:text-sm text-secondary leading-relaxed">
						{currentStageInfo.note}
					</p>

					{#if !RARE_LINES[inspectorStage] && currentStageInfo.setup}
						<div class="flex flex-col gap-1.5">
							<h4 class="text-xs font-mono font-bold text-secondary">
								{inspectorStage === PS_STAGE ? "浸洗工序" : "加工设置"}
							</h4>
							<SetupBadge setup={currentStageInfo.setup} detailed={true} />
						</div>
					{/if}

					{#if route.view !== "unit"}
						<a href={`#unit/${inspectorStage}`} class="btn-solid justify-center text-xs"> 展开环节流向 → </a>
					{/if}

					{#if currentStageOutEdges.length > 0}
						<div class="flex flex-col gap-1.5">
							<h4 class="text-xs font-mono font-bold text-secondary">产物去向</h4>
							<div class="flex flex-wrap gap-1.5">
								{#each currentStageOutEdges as edge}
									{#if db.stages[edge.to]}
										<a href={`#unit/${edge.to}`} class="btn-tag text-xs font-mono">{edge.to}</a>
									{:else if edge.to === HUB_NAME}
										<a href="#home" class="btn-tag text-xs font-mono">{edge.to}</a>
									{:else}
										<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{edge.to}</span>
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
								<a href={`#unit/${inspectorStage}/${target}`} class="px-2.5 py-2 border border-shadow bg-background hover:border-primary transition-colors flex items-center justify-between gap-2 text-xs">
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
							<div class="mt-2">
								{#if currentStageInfo.rule}
									<div class="p-2.5 border border-shadow bg-code-bg flex flex-col gap-2">
										<div class="flex items-center justify-between text-xs font-mono">
											<span class="text-secondary">矿典表达式</span>
											<button type="button" class="btn-tag text-xs" onclick={() => copyRule(inspectorStage)}>{copiedStage === inspectorStage ? "已复制 ✓" : "复制整行"}</button>
										</div>
										<pre class="font-mono text-xs text-info whitespace-pre-wrap break-all">{currentStageInfo.rule}</pre>
									</div>
								{:else if currentStageInfo.samples.length > 0}
									<div class="flex flex-wrap gap-1.5">
										{#each currentStageInfo.samples as s}
											<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-background">{s}</span>
										{/each}
									</div>
								{:else}
									<p class="text-xs text-secondary">接收未匹配或溢出的物品。</p>
								{/if}
							</div>
						</details>

						{#if inspectorStage === PS_STAGE}
							<a href={`#${PS_REAGENT_PATH}`} class="btn-solid justify-center text-xs mt-1"> 打开药剂自补子图 → </a>
							<p class="text-xs text-secondary">水电解与制药电解的副产氢气合并回收。储氢空间不足会暂停生产。</p>
						{/if}
					</div>
				{/if}
			</aside>
		</div>
	{/if}
</div>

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
							<a href={`#supply/${m.name}`} class="supply-text link">{m.name}</a>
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
		<p class="text-xs text-secondary my-3">可下载单表配置（CSV / TXT）或新窗口查看简明网络总览图。</p>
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
.luv-hub-feeds {
	outline: 2px solid var(--luv-ink-accent);
	outline-offset: 2px;
}

.luv-dialog::backdrop {
	background-color: rgba(0, 0, 0, 0.45);
}
</style>
