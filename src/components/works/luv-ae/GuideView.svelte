<script lang="ts">
import { onMount, tick } from "svelte";
import Icon from "$components/Icon.svelte";
import BlockIcon from "./BlockIcon.svelte";
import MonaziteStorage from "./MonaziteStorage.svelte";
import ReactorWiring from "./ReactorWiring.svelte";
import Scene3D from "./Scene3D.svelte";
import { MONO_STAGE, displayName, formatCount, type GraphsData, type TopologyData } from "$lib/luv-ae";
import { structureBom, structureDef, type Scene, type StructureId } from "$lib/luv-ae-3d";
import { rigScene, stageRigs, type DeviceRig } from "$lib/luv-ae-scenes";
import { GUIDE_STEPS, GUIDE_TROUBLES, guideStep, parsePipes, pipesOf, readProgress, writeProgress, type GuideStep, type PipeRow } from "$lib/luv-ae-guide";

interface Props {
	db: TopologyData;
	graphs: GraphsData;
	stepId: string;
	/** A scene id of the step, or a device id for a single machine. */
	view: string;
	copied: string;
	oncopy: (stage: string) => void;
	onnotify: (message: string) => void;
}

let { db, graphs, stepId, view, copied, oncopy, onnotify }: Props = $props();

let done = $state.raw<ReadonlySet<string>>(new Set());
let pipes = $state.raw<PipeRow[]>([]);
let pipeError = $state("");
let sceneEl = $state<HTMLElement>();

let step = $derived(guideStep(stepId));
let position = $derived(GUIDE_STEPS.indexOf(step));
let rigs = $derived(step.stages.flatMap(stage => stageRigs(db, graphs, stage)));
let rig = $derived(rigs.find(r => r.device === view));
let assembly = $derived(rig ? undefined : (step.scenes.find(s => s.id === view) ?? step.scenes[0]));
let scene = $derived.by((): Scene => (rig ? rigScene(rig) : (assembly ?? step.scenes[0]).build({ db, graphs, rigs })));
let stepPipes = $derived(pipesOf(step, pipes));
let subnet = $derived(step.subnet ? db.stages[step.subnet].network.itemSubnet : undefined);
let reactors = $derived(step.subnet ? (db.stages[step.subnet].network.reactors ?? []) : []);
/** Machines of one kind share a structure, so blocks are listed once per kind. */
let kinds = $derived.by(() => {
	const groups = new Map<StructureId, number>();
	for (const r of rigs) groups.set(r.structure, (groups.get(r.structure) ?? 0) + unitsOf(r));
	return [...groups].map(([id, count]) => ({ id, count, def: structureDef(id), bom: structureBom(id) }));
});

const total = GUIDE_STEPS.reduce((sum, s) => sum + s.tasks.length, 0);
const finished = (s: GuideStep) => s.tasks.filter(t => done.has(t.id)).length;
const unitsOf = (r: DeviceRig) => (r.device.includes("1.1–1.3") ? 3 : 1);
const shortName = (r: DeviceRig) => {
	const [stage, machine, no] = r.device.split("-");
	return `${step.stages.length > 1 ? `${stage} · ` : ""}${machine}${no ? ` ${no}` : ""}`;
};

onMount(() => {
	done = readProgress();
	// Keep two open tabs in step.
	const onStorage = () => (done = readProgress());
	window.addEventListener("storage", onStorage);
	fetch("/works/luv-ae/fluid-pipes.csv")
		.then(res => {
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.text();
		})
		.then(text => (pipes = parsePipes(text)))
		.catch(err => (pipeError = err instanceof Error ? err.message : "加载失败"));
	return () => window.removeEventListener("storage", onStorage);
});

function save(next: Set<string>) {
	done = next;
	if (!writeProgress(next)) onnotify("浏览器禁止本地存储，进度不会保留");
}

function toggle(id: string) {
	const next = new Set(done);
	if (!next.delete(id)) next.add(id);
	save(next);
}

function clearStep() {
	const next = new Set(done);
	for (const task of step.tasks) next.delete(task.id);
	save(next);
}

function showScene() {
	tick().then(() => {
		if (sceneEl && sceneEl.getBoundingClientRect().top < 0) sceneEl.scrollIntoView({ block: "start" });
	});
}
</script>

<div class="guide">
	<nav class="guide-rail" aria-label="搭建步骤">
		<p class="guide-total">
			<span>总进度</span>
			<strong class="font-mono">{done.size}/{total}</strong>
			<progress max={total} value={done.size} aria-label="总进度"></progress>
		</p>
		<ol>
			{#each GUIDE_STEPS as s, i (s.id)}
				{@const count = finished(s)}
				<li>
					<a href={`#guide/${s.id}`} aria-current={s === step ? "step" : undefined} class="guide-step" class:guide-step-done={count === s.tasks.length}>
						<span class="guide-no">{count === s.tasks.length ? "✓" : i + 1}</span>
						<span class="min-w-0">{s.title}</span>
						<span class="font-mono text-xs guide-count">{count}/{s.tasks.length}</span>
					</a>
				</li>
			{/each}
		</ol>
	</nav>

	<div class="guide-body luv-board">
		<header class="guide-head">
			<h2 class="text-xl font-bold leading-snug">{position + 1}. {step.title}</h2>
			<p class="text-sm leading-relaxed">{step.goal}</p>
			<div class="flex flex-wrap items-center gap-1.5 text-xs">
				{#each step.links as link (link.hash)}
					<a href={`#${link.hash}`} class="btn-tag text-xs">{link.label}</a>
				{/each}
				<a href="/works/luv-ae/retrofit.md" download class="btn-tag text-xs">手册{step.manual} ↓</a>
			</div>
		</header>

		<section bind:this={sceneEl} aria-label="3D 装配图" class="flex flex-col gap-3">
			<div class="flex flex-wrap gap-1.5 text-xs">
				{#each step.scenes as s (s.id)}
					<a href={`#guide/${step.id}/${s.id}`} class="btn-tag text-xs" class:btn-tag-active={s === assembly} onclick={showScene}>{s.label}</a>
				{/each}
			</div>
			<p class="text-sm leading-relaxed">
				{#if rig}
					<strong>{displayName(rig.device)}</strong>。仓室按本机工序列出，位置为示例，装在其他合法格也可以。
				{:else}
					{assembly?.caption}
				{/if}
			</p>
			<Scene3D {scene} label={rig ? displayName(rig.device) : `${step.title} · ${assembly?.label}`} />
			{#if rigs.length}
				<details open={rigs.length <= 14 || Boolean(rig)}>
					<summary class="guide-summary">逐台查看结构与仓室（{rigs.length} 组设备）</summary>
					<div class="guide-devices">
						{#each rigs as r (r.device)}
							<a href={`#guide/${step.id}/${r.device}`} class="guide-device" aria-current={r === rig ? "true" : undefined} onclick={showScene}>
								<BlockIcon tex={structureDef(r.structure).face[0]} size={24} />
								<span class="min-w-0">{shortName(r)}</span>
							</a>
						{/each}
					</div>
				</details>
			{/if}
		</section>

		<section aria-labelledby="guide-tasks" class="flex flex-col gap-2">
			<div class="flex flex-wrap items-baseline gap-3">
				<h3 id="guide-tasks" class="guide-title">施工步骤</h3>
				<span class="font-mono text-xs text-secondary">{finished(step)}/{step.tasks.length}</span>
				<span class="grow"></span>
				{#if finished(step)}
					<button type="button" class="btn-tag text-xs" onclick={clearStep}>清空本步勾选</button>
				{/if}
			</div>
			<ul class="guide-tasks">
				{#each step.tasks as task (task.id)}
					<li class="guide-task" class:guide-task-done={done.has(task.id)}>
						<label>
							<input type="checkbox" checked={done.has(task.id)} onchange={() => toggle(task.id)}>
							<span>
								<strong>{task.text}</strong>
								{#if task.detail}
									<small>{task.detail}</small>
								{/if}
							</span>
						</label>
						{#if task.link}
							<a href={`#${task.link.hash}`} class="btn-tag text-xs shrink-0">{task.link.label}</a>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		{#if step.parts.length}
			<section aria-labelledby="guide-parts" class="flex flex-col gap-2">
				<h3 id="guide-parts" class="guide-title">备料</h3>
				<ul class="guide-parts">
					{#each step.parts as p, i (i)}
						<li>
							<BlockIcon tex={p.icon} size={28} />
							<span class="min-w-0">
								<strong>{p.name}</strong>
								{#if p.note}
									<small>{p.note}</small>
								{/if}
							</span>
							<span class="font-mono guide-qty">{p.qty}</span>
						</li>
					{/each}
				</ul>
				{#if kinds.length}
					<details>
						<summary class="guide-summary">机器方块清单（{kinds.length} 种机器）</summary>
						<p class="text-xs text-secondary my-2">数量为 1 台的方块数，未扣除仓室占用的外壳。每装 1 只仓室少用 1 块外壳。</p>
						<ul class="guide-kinds">
							{#each kinds as kind (kind.id)}
								<li>
									<strong class="flex items-center gap-2"><BlockIcon tex={kind.def.face[0]} size={20} />{kind.def.name} ×{kind.count}</strong>
									<span class="text-secondary">{kind.bom.length ? kind.bom.map(b => `${b.name} ${b.count}`).join("、") : "单方块机器"}</span>
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			</section>
		{/if}

		{#if step.rules.length}
			<section aria-labelledby="guide-rules" class="flex flex-col gap-2">
				<h3 id="guide-rules" class="guide-title">矿典过滤卡</h3>
				<p class="text-xs text-secondary">改卡前先断开对应的 ME存储总线，写好再接回。</p>
				<ul class="guide-rules">
					{#each step.rules as stage (stage)}
						<li>
							<a href={`#cards/${stage}`} class="link font-bold">{stage}</a>
							<code title={db.stages[stage].rule}>{db.stages[stage].rule}</code>
							<button type="button" class="btn-tag text-xs" aria-label={`复制${stage}的矿典规则`} onclick={() => oncopy(stage)}>{copied === stage ? "已复制 ✓" : "复制整行"}</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		{#if subnet && step.subnet}
			<section aria-labelledby="guide-subnet" class="flex flex-col gap-2">
				<h3 id="guide-subnet" class="guide-title">子网分区与回送白名单</h3>
				<MonaziteStorage {subnet} stageName={step.subnet} />
			</section>
		{/if}

		{#if reactors.length && step.subnet}
			<section aria-labelledby="guide-paint" class="flex flex-col gap-2">
				<h3 id="guide-paint" class="guide-title">{step.subnet === MONO_STAGE ? "反应釜电路与染色" : "复用设备电路与合料"}</h3>
				<div class="guide-reactors">
					{#each reactors as plan (plan.device)}
						<div class="flex flex-col gap-2 p-3 border border-shadow">
							<a href={`#guide/${step.id}/${plan.device}`} class="link font-bold text-sm" onclick={showScene}>{displayName(plan.device)}</a>
							<ReactorWiring {plan} steps={(step.subnet === MONO_STAGE ? db.mono.steps : db.bast.steps).filter(s => plan.groups.some(g => g.tasks.includes(s.line)))} />
						</div>
					{/each}
				</div>
			</section>
		{/if}

		{#if step.stages.length && (stepPipes.length || pipeError)}
			<section aria-labelledby="guide-pipes" class="flex flex-col gap-2">
				<h3 id="guide-pipes" class="guide-title">流体管道（{stepPipes.length} 条）</h3>
				{#if pipeError}
					<p class="text-xs text-danger">流体接线表加载失败：{pipeError}</p>
				{:else}
					<div class="guide-pipes" tabindex="-1">
						<table>
							<thead>
								<tr>
									<th>流体</th>
									<th>从</th>
									<th>到</th>
									<th>每批用量</th>
									<th>导管</th>
								</tr>
							</thead>
							<tbody>
								{#each stepPipes as p, i (i)}
									<tr title={p.note}>
										<td class="font-bold">{displayName(p.fluid)}</td>
										<td>{displayName(p.from)}</td>
										<td>{displayName(p.to)}</td>
										<td class="font-mono whitespace-nowrap">{Number(p.use) ? `${formatCount(Number(p.use))} L` : p.mode}</td>
										<td>{p.conduit}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>
		{/if}

		{#if position === GUIDE_STEPS.length - 1}
			<section aria-labelledby="guide-trouble" class="flex flex-col gap-2">
				<h3 id="guide-trouble" class="guide-title">卡住时先查这里</h3>
				<dl class="guide-trouble">
					{#each GUIDE_TROUBLES as t (t.symptom)}
						<dt>{t.symptom}</dt>
						<dd>{t.checks}</dd>
					{/each}
				</dl>
			</section>
		{/if}

		<nav class="flex flex-wrap justify-between gap-2 pt-3 border-t border-shadow" aria-label="上一步与下一步">
			{#if position > 0}
				<a href={`#guide/${GUIDE_STEPS[position - 1].id}`} class="btn-outline text-xs"><Icon name="lucide--arrow-left" size={14} />{GUIDE_STEPS[position - 1].title}</a>
			{:else}
				<span></span>
			{/if}
			{#if position < GUIDE_STEPS.length - 1}
				<a href={`#guide/${GUIDE_STEPS[position + 1].id}`} class="btn-solid text-xs">{GUIDE_STEPS[position + 1].title}<Icon name="lucide--arrow-right" size={14} /></a>
			{/if}
		</nav>
	</div>
</div>

<style>
.guide {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 1rem;
	align-items: start;
}

.guide-rail {
	border: 1px solid var(--shadow-color);
	background-color: color-mix(in srgb, var(--block-color) 45%, transparent);
}

.guide-total {
	display: grid;
	grid-template-columns: 1fr auto;
	gap: 0.375rem;
	padding: 0.75rem;
	font-size: 0.8125rem;
	border-bottom: 1px solid var(--shadow-color);
}

.guide-total progress {
	grid-column: 1 / -1;
	width: 100%;
	height: 6px;
	appearance: none;
	border: none;
	background-color: var(--shadow-color);
}

.guide-total progress::-webkit-progress-bar {
	background-color: var(--shadow-color);
}

.guide-total progress::-webkit-progress-value {
	background-color: var(--luv-ink-item);
}

.guide-total progress::-moz-progress-bar {
	background-color: var(--luv-ink-item);
}

.guide-rail ol {
	display: flex;
	overflow-x: auto;
}

.guide-step {
	display: flex;
	align-items: center;
	gap: 0.625rem;
	min-width: 11rem;
	height: 100%;
	padding: 0.6rem 0.75rem;
	font-size: 0.8125rem;
	line-height: 1.35;
	border-left: 3px solid transparent;
}

.guide-step:hover {
	background-color: var(--block-color);
}

.guide-step[aria-current] {
	border-left-color: var(--luv-ink-accent);
	background-color: var(--background-color);
	font-weight: 700;
}

.guide-no {
	flex: none;
	width: 1.5rem;
	height: 1.5rem;
	display: grid;
	place-items: center;
	border: 1px solid currentColor;
	font-family: var(--font-mono, monospace);
	font-size: 0.75rem;
}

.guide-step-done .guide-no {
	color: var(--background-color);
	background-color: var(--luv-ink-item);
	border-color: var(--luv-ink-item);
}

.guide-count {
	margin-left: auto;
	color: var(--luv-ink-secondary);
}

.guide-body {
	display: flex;
	flex-direction: column;
	gap: 1.75rem;
	min-width: 0;
	padding: 1rem;
	border: 1px solid var(--shadow-color);
	background-color: color-mix(in srgb, var(--block-color) 30%, transparent);
}

.guide-head {
	display: flex;
	flex-direction: column;
	gap: 0.625rem;
}

.guide-title {
	font-size: 1rem;
	font-weight: 700;
}

.guide-summary {
	cursor: pointer;
	font-size: 0.8125rem;
	color: var(--luv-ink-link);
}

.guide-devices {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
	gap: 0.375rem;
	margin-top: 0.5rem;
}

.guide-device {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	padding: 0.375rem 0.5rem;
	font-size: 0.75rem;
	line-height: 1.3;
	border: 1px solid var(--shadow-color);
	background-color: var(--background-color);
}

.guide-device:hover,
.guide-device[aria-current] {
	border-color: var(--primary-color);
}

.guide-device[aria-current] {
	box-shadow: inset 3px 0 0 var(--luv-ink-accent);
	font-weight: 700;
}

.guide-tasks {
	border: 1px solid var(--shadow-color);
	background-color: var(--background-color);
}

.guide-task {
	display: flex;
	align-items: flex-start;
	gap: 0.75rem;
	padding: 0.625rem 0.75rem;
}

.guide-task + .guide-task {
	border-top: 1px solid var(--shadow-color);
}

.guide-task label {
	display: flex;
	align-items: flex-start;
	gap: 0.75rem;
	flex: 1;
	min-width: 0;
	cursor: pointer;
}

.guide-task input {
	flex: none;
	width: 1.125rem;
	height: 1.125rem;
	margin-top: 0.15rem;
	accent-color: var(--luv-ink-item);
}

.guide-task strong {
	display: block;
	font-size: 0.875rem;
	font-weight: 600;
	line-height: 1.5;
}

.guide-task small,
.guide-parts small {
	display: block;
	font-size: 0.75rem;
	line-height: 1.6;
	color: var(--luv-ink-secondary);
}

.guide-task-done strong {
	color: var(--luv-ink-secondary);
	text-decoration: line-through;
}

.guide-parts {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
	gap: 1px;
	border: 1px solid var(--shadow-color);
}

.guide-parts li {
	display: flex;
	align-items: center;
	gap: 0.625rem;
	padding: 0.5rem 0.625rem;
	font-size: 0.8125rem;
	line-height: 1.4;
	background-color: var(--background-color);
	outline: 1px solid var(--shadow-color);
}

.guide-parts strong {
	font-weight: 600;
	overflow-wrap: anywhere;
}

.guide-qty {
	margin-left: auto;
	text-align: right;
	white-space: nowrap;
	font-weight: 700;
}

.guide-kinds {
	display: flex;
	flex-direction: column;
	gap: 0.625rem;
	font-size: 0.75rem;
	line-height: 1.6;
}

.guide-rules li {
	display: grid;
	grid-template-columns: 7rem minmax(0, 1fr) auto;
	align-items: center;
	gap: 0.75rem;
	padding: 0.5rem 0.75rem;
	font-size: 0.8125rem;
	border: 1px solid var(--shadow-color);
	background-color: var(--background-color);
}

.guide-rules li + li {
	border-top: none;
}

.guide-rules code {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 0.75rem;
	color: var(--luv-ink-info);
}

.guide-reactors {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
	gap: 0.75rem;
	align-items: start;
}

.guide-reactors :global(h4) {
	font-size: 0.8125rem;
}

.guide-pipes {
	max-height: 26rem;
	overflow: auto;
	border: 1px solid var(--shadow-color);
	background-color: var(--background-color);
}

.guide-pipes table {
	width: 100%;
	min-width: 46rem;
	border-collapse: collapse;
	font-size: 0.75rem;
	line-height: 1.5;
}

.guide-pipes th {
	position: sticky;
	top: 0;
	text-align: left;
	background-color: var(--block-color);
}

.guide-pipes th,
.guide-pipes td {
	padding: 0.375rem 0.625rem;
	border-bottom: 1px solid var(--shadow-color);
	vertical-align: top;
}

.guide-trouble {
	font-size: 0.8125rem;
	line-height: 1.7;
}

.guide-trouble dt {
	font-weight: 700;
}

.guide-trouble dd {
	margin-bottom: 0.75rem;
	color: var(--luv-ink-secondary);
}

@media (min-width: 1024px) {
	.guide {
		grid-template-columns: 15rem minmax(0, 1fr);
	}

	.guide-rail {
		position: sticky;
		top: 1rem;
	}

	.guide-rail ol {
		flex-direction: column;
	}
}

@media (max-width: 40rem) {
	.guide-rules li {
		grid-template-columns: minmax(0, 1fr) auto;
	}

	.guide-rules code {
		grid-column: 1 / -1;
		grid-row: 2;
	}
}
</style>
