<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { BAST_STAGE, RARE_LINES, deviceUrl, displayName, formatDose, formatIoAmount, getRareSection, subnetPath, transportRef, type RareEarthFlow, type RareEarthIO, type RareEarthStep, type TopologyData, type SupplyEdge, type TransportNode } from "$lib/luv-ae";

interface Props {
	stageName: string;
	flow: RareEarthFlow;
	db: TopologyData;
	page: string;
	focusGroup?: string;
	focusRecipe?: string;
}

let { stageName, flow, db, page, focusGroup = "", focusRecipe = "" }: Props = $props();

let supply = $derived(db.supply);
let solidRoutes = $derived.by(() => {
	const paths = new Map<string, string>();
	for (const e of db.transport.edges) {
		const route = subnetPath(db, e);
		if (route) paths.set(`${e.src}/${e.id}`, route);
	}
	return paths;
});
let meta = $derived(RARE_LINES[stageName]);
let activePage = $derived(Object.hasOwn(meta.desc, page) ? page : "主线");
let stepByLine = $derived(new Map(flow.steps.map(r => [r.line, r])));
// Include external supplies even when a borrowed recipe's physical host stage differs (e.g. L21293 hosted in 酸氢浸洗).
let stageEdges = $derived(supply.edges.filter(e => e.to === stageName || (e.line != null && stepByLine.has(e.line) && e.url.startsWith(`unit/${stageName}/`))));

function isMainStep(step: RareEarthStep): boolean {
	return flow.main.includes(step.line);
}

function stepSection(step: RareEarthStep): string {
	return getRareSection(step, flow);
}

function jumpHref(step: RareEarthStep): string {
	return `#unit/${stageName}/${stepSection(step)}/${step.group}`;
}

function deviceOf(step: RareEarthStep) {
	const ref = transportRef(stageName, step.line);
	const node = db.transport.nodes[ref];
	return node ? { ref, node, href: `#${deviceUrl(db, ref)}`, borrowed: node.host !== stageName } : undefined;
}

function crossTargets(step: RareEarthStep, io: RareEarthIO): TransportNode[] {
	const ref = transportRef(stageName, step.line);
	const seen = new Set<string>();
	const list: TransportNode[] = [];
	for (const e of db.transport.edges) {
		if (e.src !== ref || e.id !== io.id) continue;
		const node = db.transport.nodes[e.dst];
		if (!node || node.stage === stageName || seen.has(e.dst)) continue;
		seen.add(e.dst);
		list.push(node);
	}
	return list;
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
					steps
						.flatMap(step => step.inputs)
						.flatMap(io => io.sources ?? [])
						.map(l => stepByLine.get(l))
						.filter((s): s is RareEarthStep => Boolean(s) && s.group !== g.name)
						.map(s => s.group)
				)
			);

			const exits = new Map<string, { target: RareEarthStep; names: Set<string> }>();
			const crossExits = new Map<string, { node: TransportNode; names: Set<string> }>();
			const stock = new Set<string>();
			const trashed = new Set<string>();
			const recovered = new Set<string>();

			for (const u of steps) {
				const ref = transportRef(stageName, u.line);
				for (const o of u.outputs) {
					const targets = o.targets ?? [];
					if (!targets.length) {
						const cross = crossTargets(u, o);
						if (cross.length) {
							for (const node of cross) {
								const key = `${node.stage}/${node.url}`;
								const entry = crossExits.get(key) ?? { node, names: new Set<string>() };
								entry.names.add(o.name);
								crossExits.set(key, entry);
							}
						} else if (o.fluid) recovered.add(o.name);
						else if (db.transport.edges.some(e => e.src === ref && e.id === o.id && e.target === "垃圾桶")) trashed.add(o.name);
						else stock.add(o.name);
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
			const crossOutgoing = Array.from(crossExits.values());
			const feedsPerStep: SupplyEdge[][] = steps.map(r => stageEdges.filter(e => e.line === r.line));
			const lastFeedIdx = feedsPerStep.findLastIndex(es => es.length > 0);

			return {
				name: g.name,
				steps,
				upstream,
				stock: Array.from(stock),
				trashed: Array.from(trashed),
				recovered: Array.from(recovered),
				outgoing,
				crossOutgoing,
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
	if (el) el.scrollIntoView({ block: focusRecipe ? "nearest" : "start", behavior: "smooth" });
});
</script>

{#snippet stepDetail(step: RareEarthStep)}
	{@const stepFeeds = stageEdges.filter(e => e.line === step.line)}
	{@const dev = deviceOf(step)}
	<div class="flex flex-wrap items-center justify-between gap-2">
		<strong class="text-sm text-primary">{displayName(step.task)}</strong>
		{#if dev}
			<a href={dev.href} class="text-xs font-mono text-link link"> {dev.borrowed ? `复用 · ${dev.node.host} · ` : ""}{dev.node.machine} {dev.node.deviceNo} 号 · 拓扑子图 ↗ </a>
		{/if}
	</div>
	<SetupBadge setup={step.setup} detailed={true} />
	<p class="font-mono text-secondary">投入：{step.inputs.map(formatIoAmount).join(" ＋ ")}</p>
	{#each step.outputs as o}
		{@const route = solidRoutes.get(`${transportRef(stageName, step.line)}/${o.id}`)}
		{@const targets = Array.from(new Set(o.targets ?? []))
			.map(l => stepByLine.get(l))
			.filter((t): t is RareEarthStep => Boolean(t))}
		{@const cross = targets.length ? [] : crossTargets(step, o)}
		<p class="font-mono text-secondary">
			{formatIoAmount(o)} →
			{#if route}
				<span class="text-accent">{route}</span> →
			{/if}
			{#if targets.length > 0}
				{#each targets as t, ti}
					{#if ti > 0}
						、
					{/if}
					{#if t.group === step.group}
						{displayName(t.task)}
					{:else}
						<a href={jumpHref(t)} class="text-link link">{displayName(t.task)}</a>
					{/if}
				{/each}
			{:else if cross.length > 0}
				{#each cross as t, ti}
					{#if ti > 0}
						、
					{/if}
					<a href={`#${t.url}`} class="text-link link">{t.stage} · {displayName(t.task)}</a>
				{/each}
			{:else if !o.fluid && db.transport.edges.some(e => e.src === transportRef(stageName, step.line) && e.id === o.id && e.target === "垃圾桶")}
				<a href="#unit/垃圾桶" class="text-link link">垃圾桶</a>
			{:else}
				{o.fluid ? "流体回收" : "成品归仓"}
			{/if}
			{o.hint ? `，${displayName(o.hint)}` : ""}
		</p>
	{/each}
	{#each step.inputs.filter(f => f.hint) as f}
		<p class="text-secondary">{displayName(f.name)} · {displayName(f.hint ?? "")}</p>
	{/each}
	{#if stepFeeds.length > 0}
		<div class="flex flex-wrap gap-1.5 pt-1">
			{#each stepFeeds as edge}
				<a href={`#supply/${edge.name}`} class="px-2 py-0.5 font-mono supply-chip"> {edge.form === "固体" ? "主网取料" : "外网"} · {edge.mode} {displayName(edge.name)} </a>
			{/each}
		</div>
	{/if}
	{#if step.note}
		<p class="text-warning">{displayName(step.note)}</p>
	{/if}
{/snippet}

<div class="p-3 sm:p-5 flex flex-col gap-4">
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

			<section id={`phase-${group.name}`} aria-labelledby={`phase-title-${group.name}`} class="p-3 sm:p-4 border border-shadow bg-background/70 flex flex-col gap-3" class:luv-target={isFocused}>
				<div class="flex flex-wrap items-center gap-2">
					<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent">
						{activePage === "主线" ? `主线 ${idx + 1}` : activePage === "药剂与回用" ? "回用与补给" : "分离支路"}
					</span>
					<h4 id={`phase-title-${group.name}`} class="text-base font-bold">{group.name}</h4>
					<span class="grow"></span>
					<span class="text-xs font-mono text-secondary">{group.steps.length} 道工序</span>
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

					<ol class="luv-steps" style={`--step-cols: ${Math.min(group.steps.length, 4)}`}>
						{#each group.steps as step, si (step.line)}
							{@const feeds = group.feedsPerStep[si]}
							{@const firstNode = feeds[0] ? supply.nodes[feeds[0].target] : undefined}
							{@const taskUrl = firstNode?.url ?? `unit/${stageName}/${activePage}/${step.group}/${step.line}`}
							{@const isActiveTask = isFocused && String(step.line) === focusRecipe}
							{@const dev = deviceOf(step)}

							<li class="luv-step flex flex-col justify-end gap-2 min-w-0">
								{#if feeds.length > 0}
									<div class="flex flex-col gap-1">
										{#each feeds as edge}
											<a href={`#supply/${edge.name}`} title={edge.note || supply.modes[edge.mode]} class="px-2 py-1 text-center text-xs supply-box hover:opacity-90 transition-opacity">
												<strong class="block font-semibold truncate">{displayName(edge.name)}</strong>
												<span class="block text-[0.7rem] font-mono text-secondary">{edge.form === "固体" ? "主网取料" : edge.mode} · {formatDose(edge)}</span>
											</a>
										{/each}
										<div class="feed-drop" aria-hidden="true"></div>
									</div>
								{/if}

								<a
									href={`#${taskUrl}`}
									aria-current={isActiveTask ? "true" : undefined}
									class="relative px-2 pt-4 pb-2.5 border text-center flex flex-col items-center justify-center gap-1.5 transition-colors min-h-[86px]"
									class:task-active={isActiveTask}
									class:task-consumes={!isActiveTask && feeds.length > 0}
									class:task-plain={!isActiveTask && feeds.length === 0}
								>
									{#if group.steps.length > 1}
										<span class="step-index font-mono" aria-hidden="true">{si + 1}</span>
									{/if}
									<span class="text-xs sm:text-sm font-bold leading-snug">{displayName(step.task)}</span>
									<SetupBadge setup={step.setup} centered={true} />
									{#if dev}
										<span class="text-[0.68rem] font-mono leading-tight {dev.borrowed ? "text-warning" : "text-secondary"}"> {dev.borrowed ? `复用 · ${dev.node.host} · ` : ""}{dev.node.machine} {dev.node.deviceNo} 号 </span>
									{/if}
								</a>

								{#if si < group.steps.length - 1}
									<span class="luv-step-arrow" aria-hidden="true"></span>
								{/if}
							</li>
						{/each}
					</ol>
				</div>

				{#if chosenStep}
					<div class="p-3 border border-shadow chosen-recipe flex flex-col gap-1.5 text-xs">
						{@render stepDetail(chosenStep)}
					</div>
				{/if}

				{#if group.stock.length > 0}
					<p class="text-xs text-secondary">
						<span class="font-mono text-primary">归仓：</span>{group.stock.map(displayName).join("、")}
					</p>
				{/if}

				{#if group.trashed.length > 0}
					<p class="text-xs text-secondary">
						<span class="font-mono text-primary">销毁（垃圾桶）：</span>{group.trashed.map(displayName).join("、")}
					</p>
				{/if}

				{#if group.recovered.length > 0}
					<p class="text-xs text-secondary">
						<span class="font-mono text-primary">流体回收：</span>{group.recovered.map(displayName).join("、")}
					</p>
				{/if}

				{#if group.outgoing.length > 0 || group.crossOutgoing.length > 0}
					<div class="flex flex-wrap gap-1.5">
						{#each group.outgoing as ex}
							<a href={jumpHref(ex.target)} class="btn-tag text-xs font-mono"> {Array.from(ex.names).map(displayName).join("、")} → {ex.target.group}{ex.target.mode === "扩展" ? "（可选）" : ""} </a>
						{/each}
						{#each group.crossOutgoing as ex}
							<a href={`#${ex.node.url}`} class="btn-tag text-xs font-mono"> {Array.from(ex.names).map(displayName).join("、")} → {ex.node.stage} · {displayName(ex.node.task)} </a>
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
								<div class="py-2.5 first:pt-0 last:pb-0 flex flex-col gap-1 text-xs">
									{@render stepDetail(step)}
								</div>
							{/each}
						</div>
					</details>
				{/if}
			</section>

			{#if activePage === "主线" && idx < groups.length - 1}
				<div class="phase-link" aria-hidden="true"></div>
			{/if}
		{/each}
	</div>

	{#if activePage === "主线" || activePage === "元素分离"}
		<div class="flex flex-wrap items-center gap-2 pt-2 text-xs font-mono">
			{#if stageName === BAST_STAGE && activePage === "主线"}
				<a href={`#unit/${stageName}/元素分离`} class="btn-outline text-xs">元素分离</a>
				<span class="text-secondary">→</span>
			{/if}
			<span class="px-2 py-1 border border-accent/40 bg-accent/15 text-accent">{displayName(meta.end)}</span>
			<span class="text-secondary">→</span>
			<a href="#unit/成品归仓" class="btn-outline text-xs">成品归仓</a>
		</div>
	{/if}
</div>

<style>
/* Drop from the supply boxes into the task that consumes them. */
.feed-drop {
	position: relative;
	width: 2px;
	height: 10px;
	margin: 0 auto 3px;
	background-color: var(--luv-ink-supply);
}

.feed-drop::after {
	content: "";
	position: absolute;
	left: -4px;
	top: 7px;
	border: 5px solid transparent;
	border-bottom-width: 0;
	border-top: 6px solid var(--luv-ink-supply);
}

/* Link between consecutive main-line phases. */
.phase-link {
	position: relative;
	width: 2px;
	height: 14px;
	margin: -2px auto 2px;
	background-color: var(--luv-ink-accent);
}

.phase-link::after {
	content: "";
	position: absolute;
	left: -4px;
	top: 11px;
	border: 5px solid transparent;
	border-bottom-width: 0;
	border-top: 6px solid var(--luv-ink-accent);
}

.step-index {
	position: absolute;
	top: 0;
	left: 0;
	min-width: 1.15rem;
	padding: 0 0.25rem;
	font-size: 0.68rem;
	font-weight: 600;
	line-height: 1.15rem;
	color: var(--luv-ink-secondary);
	border-right: 1px solid var(--shadow-color);
	border-bottom: 1px solid var(--shadow-color);
	background-color: var(--background-color);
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

.task-active .step-index {
	color: var(--luv-ink-accent);
	border-color: var(--accent-color);
}

.chosen-recipe {
	border-left: 3px solid var(--luv-supply);
	background-color: color-mix(in srgb, var(--luv-supply) 8%, var(--background-color));
}
</style>
