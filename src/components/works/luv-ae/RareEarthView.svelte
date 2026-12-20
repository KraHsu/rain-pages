<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { BAST_STAGE, RARE_LINES, formatDose, formatIoAmount, getRareSection, type RareEarthFlow, type RareEarthStep, type SupplyData, type SupplyEdge } from "$lib/luv-ae";

interface Props {
	stageName: string;
	flow: RareEarthFlow;
	supply: SupplyData;
	page: string;
	focusGroup?: string;
	focusRecipe?: string;
}

let { stageName, flow, supply, page, focusGroup = "", focusRecipe = "" }: Props = $props();

let meta = $derived(RARE_LINES[stageName]);
let activePage = $derived(Object.hasOwn(meta.desc, page) ? page : "主线");
let stepByLine = $derived(new Map(flow.steps.map(r => [r.line, r])));
let stageEdges = $derived(supply.edges.filter(e => e.to === stageName));

function isMainStep(step: RareEarthStep): boolean {
	return flow.main.includes(step.line);
}

function stepSection(step: RareEarthStep): string {
	return getRareSection(step, flow);
}

function jumpHref(step: RareEarthStep): string {
	return `#unit/${stageName}/${stepSection(step)}/${step.group}`;
}

function phaseGroups() {
	return flow.groups
		.filter(g => {
			const first = stepByLine.get(g.lines[0]);
			return first ? stepSection(first) === activePage : false;
		})
		.map(g => {
			const steps = g.lines.map(l => stepByLine.get(l)).filter((s): s is RareEarthStep => Boolean(s));
			const upstream = Array.from(
				new Set(
					(steps[0]?.inputs ?? [])
						.flatMap(io => io.sources ?? [])
						.map(l => stepByLine.get(l))
						.filter((s): s is RareEarthStep => Boolean(s) && s.group !== g.name)
						.map(s => s.group)
				)
			);

			const exits = new Map<string, { target: RareEarthStep; names: Set<string> }>();
			const stock = new Set<string>();
			const recovered = new Set<string>();

			for (const u of steps) {
				for (const o of u.outputs) {
					const targets = o.targets ?? [];
					if (!targets.length) {
						if (o.fluid) recovered.add(o.name);
						else stock.add(o.name);
					}
					if (u.line === 23129 && o.name === "铕粉") {
						stock.add("铕粉（扣除回用量）");
					}
					for (const tLine of targets) {
						const target = stepByLine.get(tLine);
						if (!target || target.group === g.name) continue;
						const entry = exits.get(target.group) ?? { target, names: new Set<string>() };
						entry.names.add(o.name);
						exits.set(target.group, entry);
					}
				}
			}

			const outgoing = Array.from(exits.values()).sort((a, b) => Number(isMainStep(b.target)) - Number(isMainStep(a.target)));
			const feedsPerStep: SupplyEdge[][] = steps.map(r => stageEdges.filter(e => e.line === r.line));
			const lastFeedIdx = feedsPerStep.findLastIndex(es => es.length > 0);

			return {
				name: g.name,
				steps,
				upstream,
				stock: Array.from(stock),
				recovered: Array.from(recovered),
				outgoing,
				feedsPerStep,
				lastFeedIdx
			};
		});
}

let groups = $derived(phaseGroups());

function findStepByGroup(groupName: string): RareEarthStep | undefined {
	return flow.steps.find(s => s.group === groupName);
}

$effect(() => {
	if (!focusGroup) return;
	const el = document.getElementById(`phase-${focusGroup}`);
	if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
</script>

<div class="p-4 sm:p-5 flex flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-col gap-1">
			<h3 class="text-lg font-bold">{stageName}</h3>
			<p class="text-xs sm:text-sm text-secondary">{meta.desc[activePage]}</p>
		</div>
		<a href={`#ore/${meta.raw}`} class="btn-outline text-xs shrink-0">追踪粗矿</a>
	</div>

	<div class="flex flex-col gap-3">
		{#each groups as group, idx (group.name)}
			{@const isFocused = focusGroup === group.name}
			{@const chosenStep = isFocused && focusRecipe ? group.steps.find(s => String(s.line) === focusRecipe) : undefined}
			{@const restSteps = chosenStep ? group.steps.filter(s => s.line !== chosenStep.line) : group.steps}

			<section id={`phase-${group.name}`} class="p-4 border border-shadow bg-background/70 flex flex-col gap-3" class:phase-focused={isFocused}>
				<div class="flex flex-wrap items-center gap-2">
					<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent">
						{activePage === "主线" ? `主线 ${idx + 1}` : activePage === "药剂与回用" ? "回用与补给" : "分离支路"}
					</span>
					<h4 class="text-base font-bold">{group.name}</h4>
				</div>

				{#if activePage !== "主线" && group.upstream.length > 0}
					<p class="text-xs text-secondary">
						来自
						{#each group.upstream as upName, ui}
							{@const targetStep = findStepByGroup(upName)}
							{#if ui > 0}
								、
							{/if}
							{#if targetStep}
								<a href={jumpHref(targetStep)} class="text-link link">{upName}</a>
							{:else}
								{upName}
							{/if}
						{/each}
					</p>
				{/if}

				<!-- Supply + Task Flow Columns -->
				<div class="flex flex-col gap-2">
					{#if group.lastFeedIdx >= 0}
						<div class="flex items-center gap-2 text-xs font-mono">
							<a href={`#supply/环节/${stageName}`} class="px-2 py-0.5 supply-pill">外部网络</a>
							<span class="text-secondary">每批投入</span>
						</div>
					{/if}

					<div class="grid gap-3" style={`grid-template-columns: repeat(${Math.min(group.steps.length, 4)}, minmax(0, 1fr));`}>
						{#each group.steps as step, si (step.line)}
							{@const feeds = group.feedsPerStep[si]}
							{@const firstNode = feeds[0] ? supply.nodes[feeds[0].target] : undefined}
							{@const taskUrl = firstNode?.url ?? `unit/${stageName}/${activePage}/${step.group}/${step.line}`}
							{@const isActiveTask = isFocused && String(step.line) === focusRecipe}

							<div class="flex flex-col justify-end gap-2 min-w-0">
								{#if feeds.length > 0}
									<div class="flex flex-col gap-1">
										{#each feeds as edge}
											<a href={`#supply/${edge.name}`} title={edge.note || supply.modes[edge.mode]} class="px-2 py-1 text-center text-xs supply-box hover:opacity-90 transition-opacity">
												<strong class="block font-semibold truncate">{edge.name}</strong>
												<span class="block text-[0.7rem] font-mono text-secondary">{edge.mode} · {formatDose(edge)}</span>
											</a>
										{/each}
										<div class="text-center text-xs supply-text leading-none">↓</div>
									</div>
								{/if}

								<a href={`#${taskUrl}`} class="p-2.5 border text-center flex flex-col items-center justify-center gap-1.5 transition-colors min-h-[78px]" class:task-active={isActiveTask} class:task-consumes={!isActiveTask && feeds.length > 0} class:task-plain={!isActiveTask && feeds.length === 0}>
									<span class="text-xs sm:text-sm font-bold leading-snug">{step.task}</span>
									<SetupBadge setup={step.setup} centered={true} />
								</a>
							</div>
						{/each}
					</div>
				</div>

				{#if chosenStep}
					<div class="p-3 border border-shadow chosen-recipe flex flex-col gap-1.5 text-xs">
						<strong class="text-sm text-primary">{chosenStep.task}</strong>
						<SetupBadge setup={chosenStep.setup} detailed={true} />
						<p class="font-mono text-secondary">投入：{chosenStep.inputs.map(formatIoAmount).join(" ＋ ")}</p>
						{#each chosenStep.outputs as o}
							{@const targets = Array.from(new Set(o.targets ?? []))
								.map(l => stepByLine.get(l))
								.filter((s): s is RareEarthStep => Boolean(s))}
							<p class="font-mono text-secondary">
								{formatIoAmount(o)} →
								{#if targets.length > 0}
									{#each targets as t, ti}
										{#if ti > 0}
											、
										{/if}
										{#if t.group === chosenStep.group}
											{t.task}
										{:else}
											<a href={jumpHref(t)} class="text-link link">{t.task}</a>
										{/if}
									{/each}
								{:else}
									{o.fluid ? "副产流体回收" : "成品归仓"}
								{/if}
								{o.hint ? `，${o.hint}` : ""}
							</p>
						{/each}
						{#if chosenStep.note}
							<p class="text-warning">{chosenStep.note}</p>
						{/if}
					</div>
				{/if}

				{#if group.stock.length > 0}
					<p class="text-xs text-secondary">
						<span class="font-mono text-primary">归仓：</span>{group.stock.join("、")}
					</p>
				{/if}

				{#if group.recovered.length > 0}
					<p class="text-xs text-secondary">
						<span class="font-mono text-primary">流体回收：</span>{group.recovered.join("、")}
					</p>
				{/if}

				{#if group.outgoing.length > 0}
					<div class="flex flex-wrap gap-1.5">
						{#each group.outgoing as ex}
							<a href={jumpHref(ex.target)} class="btn-tag text-xs font-mono"> {Array.from(ex.names).join("、")} → {ex.target.group}{ex.target.mode === "扩展" ? "（可选）" : ""} </a>
						{/each}
					</div>
				{/if}

				{#if restSteps.length > 0}
					<details class="pt-1 border-t border-dashed border-shadow/70">
						<summary class="cursor-pointer text-xs font-mono text-link">
							{chosenStep ? "展开其余工序" : "查看配置与物料变化"}
						</summary>
						<div class="mt-2.5 flex flex-col divide-y divide-shadow/60">
							{#each restSteps as step (step.line)}
								{@const stepFeeds = stageEdges.filter(e => e.line === step.line)}
								<div class="py-2.5 first:pt-0 last:pb-0 flex flex-col gap-1 text-xs">
									<strong class="text-sm text-primary">{step.task}</strong>
									<SetupBadge setup={step.setup} detailed={true} />
									<p class="font-mono text-secondary">投入：{step.inputs.map(formatIoAmount).join(" ＋ ")}</p>
									{#each step.outputs as o}
										{@const targets = Array.from(new Set(o.targets ?? []))
											.map(l => stepByLine.get(l))
											.filter((s): s is RareEarthStep => Boolean(s))}
										<p class="font-mono text-secondary">
											{formatIoAmount(o)} →
											{#if targets.length > 0}
												{#each targets as t, ti}
													{#if ti > 0}
														、
													{/if}
													{#if t.group === step.group}
														{t.task}
													{:else}
														<a href={jumpHref(t)} class="text-link link">{t.task}</a>
													{/if}
												{/each}
											{:else}
												{o.fluid ? "副产流体回收" : "成品归仓"}
											{/if}
											{o.hint ? `，${o.hint}` : ""}
										</p>
									{/each}
									{#each step.inputs.filter(f => f.hint) as f}
										<p class="text-secondary">{f.name} · {f.hint}</p>
									{/each}
									{#if stepFeeds.length > 0}
										<div class="flex flex-wrap gap-1.5 pt-1">
											{#each stepFeeds as edge}
												<a href={`#supply/${edge.name}`} class="px-2 py-0.5 font-mono supply-chip"> 外网 · {edge.mode} {edge.name} </a>
											{/each}
										</div>
									{/if}
									{#if step.note}
										<p class="text-warning">{step.note}</p>
									{/if}
								</div>
							{/each}
						</div>
					</details>
				{/if}
			</section>

			{#if activePage === "主线" && idx < groups.length - 1}
				<div class="text-center font-mono text-accent text-sm leading-none select-none">↓</div>
			{/if}
		{/each}
	</div>

	{#if activePage === "主线" || activePage === "元素分离"}
		<div class="flex flex-wrap items-center gap-2 pt-2 text-xs font-mono">
			{#if stageName === BAST_STAGE && activePage === "主线"}
				<a href={`#unit/${stageName}/元素分离`} class="btn-outline text-xs">元素分离</a>
				<span class="text-secondary">→</span>
			{/if}
			<span class="px-2 py-1 border border-accent/40 bg-accent/15 text-accent">{meta.end}</span>
			<span class="text-secondary">→</span>
			<a href="#unit/成品归仓" class="btn-outline text-xs">成品归仓</a>
		</div>
	{/if}
</div>

<style>
.phase-focused {
	border-color: var(--accent-color);
	box-shadow: inset 3px 0 0 var(--accent-color);
}

.supply-pill {
	background-color: var(--luv-supply);
	color: var(--background-color);
}

.supply-text {
	color: var(--luv-supply);
}

.supply-box {
	border: 1px solid color-mix(in srgb, var(--luv-supply) 40%, transparent);
	background-color: color-mix(in srgb, var(--luv-supply) 10%, var(--background-color));
	color: var(--luv-supply);
}

.supply-chip {
	background-color: color-mix(in srgb, var(--luv-supply) 14%, transparent);
	color: var(--luv-supply);
	border: 1px solid color-mix(in srgb, var(--luv-supply) 35%, transparent);
}

.task-plain {
	border-color: var(--shadow-color);
	background-color: var(--block-color);
}

.task-plain:hover {
	border-color: var(--primary-color);
}

.task-consumes {
	border-color: color-mix(in srgb, var(--accent-color) 45%, var(--shadow-color));
	background-color: color-mix(in srgb, var(--accent-color) 10%, var(--block-color));
}

.task-consumes:hover {
	border-color: var(--accent-color);
}

.task-active {
	border-color: var(--accent-color);
	background-color: color-mix(in srgb, var(--accent-color) 20%, var(--block-color));
}

.chosen-recipe {
	border-left: 3px solid var(--luv-supply);
	background-color: color-mix(in srgb, var(--luv-supply) 8%, var(--background-color));
}
</style>
