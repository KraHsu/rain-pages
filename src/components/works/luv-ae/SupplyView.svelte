<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { BAST_STAGE, ELECTRO_STAGE, INDIUM_STAGE, MONO_STAGE, PS_REAGENT_PATH, PS_STAGE, deviceUrl, displayName, formatDose, type RecipeSetup, type SupplyEdge, type SupplyNode, type TopologyData, type TransportNode } from "$lib/luv-ae";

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
let primingItems = $derived((sp.priming ?? []).filter(p => (!activeStage || p.stage === activeStage) && (!activeMaterial || p.id === activeMaterial.id)));
let uniqueTargetsCount = $derived(new Set(activeEdges.map(e => e.target)).size);
let title = $derived(displayName(activeStage || activeMaterial?.name || "原料与接收工序"));

function findTransportNode(dest: SupplyNode): TransportNode | undefined {
	if (dest.line == null) return undefined;
	return Object.values(db.transport.nodes).find(node => node.line === dest.line && (node.url === dest.url || node.host === dest.stage || node.stage === dest.stage));
}

function getSetupForNode(dest: SupplyNode): RecipeSetup | undefined {
	if (dest.line != null) {
		const byUrl = dest.url.startsWith(`unit/${MONO_STAGE}/`)
			? db.mono.steps
			: dest.url.startsWith(`unit/${BAST_STAGE}/`)
				? db.bast.steps
				: dest.url.startsWith(`unit/${PS_STAGE}/`)
					? db.ps.steps
					: dest.url.startsWith(`unit/${INDIUM_STAGE}/`) || dest.url.startsWith(`unit/${ELECTRO_STAGE}/`)
						? db.indium.steps
						: undefined;
		const matched = byUrl?.find(s => s.line === dest.line)?.setup;
		if (matched) return matched;
		for (const list of [db.ps.steps, db.mono.steps, db.bast.steps, db.indium.steps]) {
			const found = list.find(s => s.line === dest.line)?.setup;
			if (found) return found;
		}
	}
	return db.stages[dest.stage]?.setup;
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
		<span class="text-xs text-secondary">仅列外部网络常供输入（固体经主网补入成品库存，流体走独立管道）；一次性首充闭环物见下方清单。</span>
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
			<span class="supply-text font-bold" aria-hidden="true">→</span>
			<strong>{title}</strong>
			<span class="grow"></span>
			<span class="text-xs font-mono text-secondary">{uniqueTargetsCount} 道工序 · {activeEdges.length} 条常供线{primingItems.length ? ` · ${primingItems.length} 项一次性首充` : ""}</span>
		</div>

		<div class="luv-tree">
			{#each activeStages as stageName (stageName)}
				{@const edges = activeEdges.filter(e => e.to === stageName)}
				{@const targets = uniqueTargets(edges)}
				{@const stageHref = stageName === PS_STAGE ? `#${PS_REAGENT_PATH}` : `#unit/${stageName}`}

				<section class="luv-branch flex flex-col gap-2" aria-label={stageName}>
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
							{@const setup = getSetupForNode(dest)}
							{@const trNode = findTransportNode(dest)}

							<div class="flex flex-col gap-1">
								<div class="grid grid-cols-1 @xl:grid-cols-[minmax(0,1fr)_auto_minmax(200px,38%)] gap-x-2 gap-y-1 items-center">
									<div class="flex flex-col gap-1.5">
										{#each supplies as edge}
											<div class="px-2.5 py-1.5 border border-shadow bg-background flex items-center gap-2 text-xs">
												<span class={`px-1.5 py-0.5 font-mono text-[0.7rem] shrink-0 mode-badge-${modeIndex(edge.mode)}`}>
													{edge.form === "固体" ? `主网补库 · ${edge.mode}` : edge.mode}
												</span>
												<a href={`#supply/${edge.name}`} class="font-medium supply-text link truncate">
													{displayName(edge.name)}
												</a>
												<strong class="ml-auto font-mono text-primary tabular-nums shrink-0">
													{formatDose(edge)}
												</strong>
											</div>
										{/each}
									</div>

									<span class="font-mono supply-text text-center px-1 leading-none rotate-90 @xl:rotate-0" aria-hidden="true">→</span>

									<a href={`#${dest.url}`} class="p-2.5 border border-accent/45 bg-accent/10 hover:border-accent transition-colors flex flex-col items-center justify-center gap-1 text-center">
										<span class="text-xs sm:text-sm font-semibold text-primary">{displayName(dest.task)} ↗</span>
										<SetupBadge {setup} centered={true} />
										{#if trNode}
											<span class="text-[0.68rem] font-mono text-secondary"> {trNode.stage !== trNode.host ? `${trNode.stage}借用 · ` : ""}{trNode.machine} {trNode.deviceNo} 号 </span>
										{/if}
									</a>
								</div>

								{#if !showAll}
									{#each supplies.filter(e => e.note) as edge}
										<p class="text-xs text-secondary pl-2"><span class="font-mono text-primary">{displayName(edge.name)}</span>：{displayName(edge.note ?? "")}</p>
									{/each}
								{/if}
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>

		{#if primingItems.length > 0}
			<section aria-label="首充与内部循环清单" class="p-4 border border-shadow bg-background flex flex-col gap-2.5">
				<div class="flex flex-wrap items-baseline justify-between gap-2">
					<h4 class="text-sm font-bold text-primary">首充 + 内部循环（一次性预充，不从外部拉取）</h4>
					<span class="text-xs font-mono text-secondary">{primingItems.length} 项</span>
				</div>
				<p class="text-xs text-secondary leading-relaxed">以下物料仅需启动时手动首充一次即可在回路内循环（不再接入外部常供管道或补库线）。</p>
				<div class="flex flex-col divide-y divide-shadow/60">
					{#each primingItems as p (`${p.stage}-${p.id}-${p.device}`)}
						{@const resolved = p.ref ? deviceUrl(db, p.ref) : ""}
						{@const targetHref = `#${resolved || `unit/${p.stage}`}`}
						<div class="py-2 first:pt-0 last:pb-0 flex flex-col gap-1 text-xs">
							<div class="flex flex-wrap items-center gap-2">
								<span class="px-1.5 py-0.5 font-mono text-[0.7rem] border border-accent/40 bg-accent/15 text-accent">{p.fluid ? "流体首充" : "固体首充"}</span>
								<strong class="text-primary">{displayName(p.name)}</strong>
								<span class="font-mono font-semibold text-accent">{displayName(p.qty)}</span>
								<span class="grow"></span>
								<a href={targetHref} class="font-mono text-link link">{p.stage} · {displayName(p.device)} ↗</a>
							</div>
							{#if p.note}
								<p class="text-secondary leading-relaxed">{displayName(p.note)}</p>
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}
	</div>
</div>
