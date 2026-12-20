<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { BAST_STAGE, MONO_STAGE, PS_REAGENT_PATH, PS_STAGE, formatDose, type RecipeSetup, type SupplyEdge, type TopologyData } from "$lib/luv-ae";

interface Props {
	db: TopologyData;
	filterKey?: string;
	filterStage?: string;
}

let { db, filterKey = "", filterStage = "" }: Props = $props();

let sp = $derived(db.supply);
let modeNames = $derived(Object.keys(sp.modes));
let activeStage = $derived(filterKey === "环节" && sp.stages.includes(filterStage) ? filterStage : "");
let activeMaterial = $derived(sp.materials.find(m => m.name === filterKey));
let showAll = $derived(!activeStage && !activeMaterial);

let activeEdges = $derived(sp.edges.filter(e => (!activeStage || e.to === activeStage) && (!activeMaterial || e.id === activeMaterial.id)));
let activeStages = $derived(sp.stages.filter(g => activeEdges.some(e => e.to === g)));
let uniqueTargetsCount = $derived(new Set(activeEdges.map(e => e.target)).size);
let title = $derived(activeStage || activeMaterial?.name || "原料与接收工序");

function getSetupForNode(stageName: string, line: number | null): RecipeSetup | undefined {
	if (stageName === PS_STAGE) return db.ps.steps.find(s => s.line === line)?.setup;
	if (stageName === MONO_STAGE) return db.mono.steps.find(s => s.line === line)?.setup;
	if (stageName === BAST_STAGE) return db.bast.steps.find(s => s.line === line)?.setup;
	return db.stages[stageName]?.setup;
}

function uniqueTargets(edges: SupplyEdge[]): string[] {
	return Array.from(new Set(edges.map(e => e.target)));
}

function modeIndex(mode: string): number {
	return Math.max(modeNames.indexOf(mode), 0);
}
</script>

<div class="flex flex-col">
	<!-- Top Bar -->
	<div class="p-4 border-b border-shadow flex flex-wrap items-center gap-2.5 bg-block/40">
		<h3 class="text-base font-bold">外部网络</h3>
		<select aria-label="按环节查看补料" value={activeStage ? `supply/环节/${activeStage}` : "supply"} onchange={e => (window.location.hash = (e.currentTarget as HTMLSelectElement).value)} class="border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary focus:border-primary outline-none">
			<option value="supply">全部环节</option>
			{#each sp.stages as g}
				<option value={`supply/环节/${g}`}>{g}</option>
			{/each}
		</select>
		<span class="grow"></span>
		<a href={showAll ? "#home" : "#supply"} class="btn-outline text-xs">
			{showAll ? "返回总图" : "全部补料"}
		</a>
		<a href="/works/luv-ae/supply.csv" download class="btn-outline text-xs">下载清单 ↓</a>
	</div>

	<!-- Tree Distribution -->
	<div class="p-4 sm:p-5 dot-paper flex flex-col gap-4">
		<div class="p-3 border border-shadow bg-background flex flex-wrap items-center gap-2.5 text-sm">
			<a href="#supply" class="px-2.5 py-1 text-xs font-mono supply-pill">外部网络</a>
			<span class="supply-text font-bold">→</span>
			<strong>{title}</strong>
			<span class="grow"></span>
			<span class="text-xs font-mono text-secondary">{uniqueTargetsCount} 道工序 · {activeEdges.length} 条补料线</span>
		</div>

		<div class="pl-4 sm:pl-6 border-l-2 supply-border flex flex-col gap-4">
			{#each activeStages as stageName (stageName)}
				{@const edges = activeEdges.filter(e => e.to === stageName)}
				{@const targets = uniqueTargets(edges)}
				{@const stageHref = stageName === PS_STAGE ? `#${PS_REAGENT_PATH}` : `#unit/${stageName}`}

				<section class="flex flex-col gap-2">
					<header class="px-3 py-2 border border-shadow bg-block/80 flex flex-wrap items-center gap-2 text-xs">
						<a href={stageHref} class="text-sm font-bold text-primary link">{stageName}</a>
						<span class="font-mono text-secondary">{targets.length} 道</span>
						<span class="grow"></span>
						{#if showAll}
							<a href={`#supply/环节/${stageName}`} class="font-mono text-link link">只看此环节</a>
						{:else}
							<a href={stageHref} class="font-mono text-link link">
								{stageName === PS_STAGE ? "查看药剂子图 ↗" : "查看环节 ↗"}
							</a>
						{/if}
					</header>

					<div class="flex flex-col gap-2">
						{#each targets as key (key)}
							{@const dest = sp.nodes[key]}
							{@const supplies = edges.filter(e => e.target === key)}
							{@const setup = getSetupForNode(dest.stage, dest.line)}

							<div class="flex flex-col gap-1">
								<div class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(220px,38%)] gap-2 items-center">
									<div class="flex flex-col gap-1.5">
										{#each supplies as edge}
											<div class="px-2.5 py-1.5 border border-shadow bg-background flex items-center gap-2 text-xs">
												<span class={`px-1.5 py-0.5 font-mono text-[0.7rem] shrink-0 mode-badge-${modeIndex(edge.mode)}`}>
													{edge.mode}
												</span>
												<a href={`#supply/${edge.name}`} class="font-medium supply-text link truncate">
													{edge.name}
												</a>
												<strong class="ml-auto font-mono text-primary tabular-nums shrink-0">
													{formatDose(edge)}
												</strong>
											</div>
										{/each}
									</div>

									<span class="hidden md:inline-block font-mono supply-text text-center px-1">→</span>

									<a href={`#${dest.url}`} class="p-2.5 border border-accent/45 bg-accent/10 hover:border-accent transition-colors flex flex-col items-center justify-center gap-1 text-center">
										<span class="text-xs sm:text-sm font-semibold text-primary">{dest.task} ↗</span>
										<SetupBadge {setup} centered={true} />
									</a>
								</div>

								{#if !showAll}
									{#each supplies.filter(e => e.note) as edge}
										<p class="text-xs text-secondary pl-2"><span class="font-mono text-primary">{edge.name}</span>：{edge.note}</p>
									{/each}
								{/if}
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	</div>
</div>

<style>
.supply-pill {
	background-color: var(--luv-supply);
	color: var(--background-color);
}

.supply-text {
	color: var(--luv-supply);
}

.supply-border {
	border-color: color-mix(in srgb, var(--luv-supply) 50%, transparent);
}

.mode-badge-0 {
	background-color: color-mix(in srgb, var(--accent-color) 18%, transparent);
	color: var(--accent-color);
}

.mode-badge-1 {
	background-color: color-mix(in srgb, var(--info-color) 18%, transparent);
	color: var(--info-color);
}

.mode-badge-2 {
	background-color: color-mix(in srgb, var(--warning-color) 20%, transparent);
	color: var(--warning-color);
}

.mode-badge-3 {
	background-color: color-mix(in srgb, var(--secondary-color) 20%, transparent);
	color: var(--secondary-color);
}

.mode-badge-4 {
	background-color: color-mix(in srgb, var(--danger-color) 18%, transparent);
	color: var(--danger-color);
}
</style>
