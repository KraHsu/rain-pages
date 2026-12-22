<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { PS_STAGE, PS_REAGENT_PATH, displayName, formatCircuit, formatCount, type PsData, type RareEarthIO, type StageInfo, type SupplyEdge } from "$lib/luv-ae";

interface Props {
	ps: PsData;
	stage: StageInfo;
	stageEdges: SupplyEdge[];
	selected?: string;
}

let { ps, stage, stageEdges, selected = "" }: Props = $props();

let oxygenShare = $state(0);

let balance = $derived.by(() => {
	const baseO2 = ps.net.氧 ?? 6000;
	const baseWater = ps.net.水 ?? 6000;
	const baseH2 = ps.net.氢 ?? 14000;
	const oxygen = (baseO2 * oxygenShare) / 100;
	const water = baseWater - oxygen;
	const gas = baseH2 - oxygen * 2;
	return {
		oxygen,
		water,
		gas,
		gasA: water * 2,
		sulfur: ps.net.硫粉,
		base: ps.net.氢氧化钠粉
	};
});

function formatQty(m: RareEarthIO): string {
	return `${displayName(m.name)}${m.fluid ? ` ${formatCount(m.qty)} L` : ` ×${formatCount(m.qty)}`}`;
}

const originHref = `#supply/环节/${PS_STAGE}`;
const stepMobileFlowLabels = ["", "氧", "硫酸", "硫酸氢钠粉"];
const stepMobileNotes = ["副产氢 → 制药储氢罐（优先氟石氢洗，余量溢流流体回收）", "", "↩ 每批 9,000 L 水送回合成硫酸", "副产氢 → 制药储氢罐（优先氟石氢洗，余量溢流流体回收）"];
const svgX = [14, 256, 498, 740];

$effect(() => {
	if (!selected) return;
	document.getElementById(`ps-step-${selected}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
</script>

<section class="rx-shell flex flex-col gap-4">
	<div class="flex flex-wrap items-center gap-2">
		<h3 class="text-base font-bold">药剂自补</h3>
		<span class="px-2 py-0.5 text-xs font-mono border border-accent/40 bg-accent/15 text-accent"> 过硫酸钠浸洗 · 内部工序 </span>
		<span class="grow"></span>
		<a href={originHref} class="text-xs font-mono supply-link link">查看外供 ↗</a>
	</div>

	<!-- Desktop SVG Flow Graph -->
	<svg class="rx-svg w-full max-w-[1040px] mx-auto hidden @3xl:block" viewBox="0 0 936 364" role="img" aria-label="外网供料至制氧、制酸和中和，工艺水回流，药剂进入浸洗，两路氢入制药储氢罐并溢流至流体回收">
		<defs>
			<marker id="rxMain" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
				<path d="M0 0L10 5L0 10Z" fill="var(--luv-ink-accent)" />
			</marker>
			<marker id="rxFeed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
				<path d="M0 0L10 5L0 10Z" fill="var(--luv-ink-supply)" />
			</marker>
			<marker id="rxLoop" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
				<path d="M0 0L10 5L0 10Z" fill="var(--luv-ink-info)" />
			</marker>
			<marker id="rxGas" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
				<path d="M0 0L10 5L0 10Z" fill="var(--luv-ink-warning)" />
			</marker>
		</defs>

		<!-- External supply bus -->
		<a href={originHref}>
			<rect x="14" y="8" width="634" height="40" rx="6" class="svg-bus-box" />
			<text x="331" y="34" class="svg-bus-text">外部网络 · 固体经主网补库 · 流体直供 ↗</text>
		</a>

		<!-- Local oxygen feed -->
		<g class:svg-idle={oxygenShare === 100}>
			<path class="svg-feed" d="M89 48V72" marker-end="url(#rxFeed)" />
			<a href="#supply/水" class="svg-feed-link"><text x="89" y="97">水 · 制氧</text></a>
			<path class="svg-feed" d="M89 108V150" marker-end="url(#rxFeed)" />
		</g>

		<!-- Acid feed -->
		<path class="svg-feed" d="M331 48V61" marker-end="url(#rxFeed)" />
		<a href="#supply/硫粉" class="svg-feed-link"><text x="331" y="80">主网取硫粉</text></a>
		<a href="#supply/水" class="svg-feed-link"><text x="331" y="101">水 · 首充</text></a>
		<a href="#supply/氧" class="svg-feed-link"><text x="331" y="122">氧 · 补充</text></a>
		<path class="svg-feed" d="M331 128V150" marker-end="url(#rxFeed)" />

		<!-- Neutralize feed -->
		<path class="svg-feed" d="M573 48V72" marker-end="url(#rxFeed)" />
		<a href="#supply/氢氧化钠粉" class="svg-feed-link"><text x="573" y="97">主网取氢氧化钠粉</text></a>
		<path class="svg-feed" d="M573 108V150" marker-end="url(#rxFeed)" />

		<!-- 4 Step nodes -->
		{#each ps.steps as step, idx}
			{@const x = svgX[idx]}
			<g class:svg-idle={idx === 0 && oxygenShare === 100}>
				<a href={`#${PS_REAGENT_PATH}/${step.task}`} class="svg-step" class:svg-step-active={selected === step.task}>
					<rect {x} y="151" width="150" height="72" rx="6" />
					<text x={x + 75} y="172" class="svg-step-title">{step.task}</text>
					<text x={x + 75} y="193" class="svg-step-sub">{displayName(step.setup.machine)}</text>
					<text x={x + 75} y="213" class="svg-step-circuit">{formatCircuit(step.setup)}</text>
				</a>
				{#if idx === 0}
					<path class="svg-main" d="M164 187H255" marker-end="url(#rxMain)" />
					<text x="210" y="175" class="svg-token">氧</text>
				{:else if idx === 1}
					<path class="svg-main" d="M406 187H497" marker-end="url(#rxMain)" />
					<text x="452" y="175" class="svg-token">硫酸</text>
				{:else if idx === 2}
					<path class="svg-main" d="M648 187H739" marker-end="url(#rxMain)" />
					<text x="694" y="175" class="svg-token">硫酸氢钠粉</text>
				{/if}
			</g>
		{/each}

		<!-- Output to washing unit -->
		<path class="svg-main" d="M815 151V73" marker-end="url(#rxMain)" />
		<text x="815" y="114" class="svg-token svg-token-halo">过硫酸钠</text>
		<a href={`#unit/${PS_STAGE}`}>
			<rect x="714" y="8" width="202" height="64" rx="6" class="svg-target-box" />
			<text x="815" y="33" class="svg-target-title">{displayName(stage.setup?.machine ?? PS_STAGE)}</text>
			<text x="815" y="56" class="svg-target-sub">浸洗 100 L / 份 · {formatCircuit(stage.setup)}</text>
		</a>

		<!-- Water return loop -->
		<path class="svg-loop" d="M573 223V270H331V225" marker-end="url(#rxLoop)" />
		<text x="452" y="258" class="svg-return">← 中和回水</text>

		<!-- Hydrogen recovery + overflow -->
		<g class:svg-idle={oxygenShare === 100}>
			<path class="svg-gas" d="M89 223V322H318" marker-end="url(#rxGas)" />
			<text x="200" y="308" class="svg-hydrogen">氢 {formatCount(balance.gasA)} L</text>
		</g>
		<path class="svg-gas" d="M815 223V322H586" marker-end="url(#rxGas)" />
		<text x="702" y="308" class="svg-hydrogen">氢 2,000 L</text>
		<a href="#links/回收/过硫酸钠浸洗">
			<rect x="320" y="294" width="264" height="58" rx="6" class="svg-gas-box" />
			<text x="452" y="319" class="svg-hydrogen">制药储氢罐</text>
			<text x="452" y="341" class="svg-step-sub">优先供氟石氢洗 · 余量溢流至流体回收 ↗</text>
		</a>
	</svg>

	<!-- Mobile Compact Flow -->
	<div class="flex flex-col items-center gap-3 @3xl:hidden">
		<a href={originHref} class="px-3 py-1 text-xs font-mono supply-pill">外部网络 ↗</a>
		{#each ps.steps as step, idx}
			{@const stepEdges = stageEdges.filter(e => e.line === step.line)}
			<div class="w-full p-3 border border-shadow bg-background/70 flex flex-col items-center gap-2 text-center" class:opacity-40={idx === 0 && oxygenShare === 100}>
				{#if stepMobileFlowLabels[idx]}
					<span class="text-xs font-mono text-accent">↓ {stepMobileFlowLabels[idx]}</span>
				{/if}
				{#if stepEdges.length > 0}
					<div class="flex flex-wrap justify-center gap-1.5">
						{#each stepEdges as edge}
							<a href={`#supply/${edge.name}`} class="px-2 py-0.5 text-xs font-mono supply-chip"> {displayName(edge.name)} · {edge.form === "固体" ? "主网取料" : edge.mode} </a>
						{/each}
					</div>
				{/if}
				<a href={`#${PS_REAGENT_PATH}/${step.task}`} class="px-3 py-1 text-sm font-bold border border-shadow" class:bg-primary={selected === step.task} class:text-background={selected === step.task}>
					{step.task}
				</a>
				<SetupBadge setup={step.setup} centered={true} />
				{#if stepMobileNotes[idx]}
					<p class="text-xs text-secondary">{stepMobileNotes[idx]}</p>
				{/if}
			</div>
		{/each}
		<div class="flex flex-col items-center gap-1 text-center">
			<span class="text-xs font-mono font-bold text-accent">↓ 过硫酸钠 → 浸洗粉碎矿</span>
			<SetupBadge setup={stage.setup} centered={true} />
		</div>
	</div>

	<!-- Oxygen Share Calculator -->
	<div class="surface-card p-4 flex flex-col gap-3">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<strong class="text-sm">每产 1,000 L 过硫酸钠</strong>
			<label class="flex items-center gap-2.5 text-xs font-mono text-secondary">
				<span>外网供氧</span>
				<output class="min-w-10 text-right font-bold text-accent tabular-nums">{oxygenShare}%</output>
				<input type="range" min={0} max={100} step={5} bind:value={oxygenShare} aria-valuetext={`外网供氧 ${oxygenShare}%`} class="w-32 sm:w-40 accent-accent cursor-pointer">
			</label>
		</div>

		<div class="grid grid-cols-2 @2xl:grid-cols-5 gap-2">
			<div class="p-2.5 border border-shadow bg-background">
				<span class="block text-xs text-secondary">硫粉</span>
				<strong class="font-mono text-base text-accent tabular-nums">{balance.sulfur} 份</strong>
			</div>
			<div class="p-2.5 border border-shadow bg-background">
				<span class="block text-xs text-secondary">氢氧化钠粉</span>
				<strong class="font-mono text-base text-accent tabular-nums">{balance.base} 份</strong>
			</div>
			<div class="p-2.5 border border-shadow bg-background">
				<span class="block text-xs text-secondary">制氧用水</span>
				<strong class="font-mono text-base text-accent tabular-nums">{formatCount(balance.water)} L</strong>
			</div>
			<div class="p-2.5 border border-shadow bg-background">
				<span class="block text-xs text-secondary">外供氧</span>
				<strong class="font-mono text-base text-accent tabular-nums">{formatCount(balance.oxygen)} L</strong>
			</div>
			<div class="p-2.5 border border-shadow bg-background col-span-2 @2xl:col-span-1">
				<span class="block text-xs text-secondary">回收氢</span>
				<strong class="font-mono text-base text-accent tabular-nums">{formatCount(balance.gas)} L</strong>
			</div>
		</div>

		<p class="text-xs text-secondary">制酸每批循环 9,000 L 水，原方案首充 {formatCount(ps.prime)} L。回水直接返回制酸，制氧用水另供。制药储氢罐必须接溢流管至流体回收（氢），避免储氢满仓停机。</p>
	</div>

	<!-- Single-Batch Recipes -->
	<div class="grid grid-cols-1 @2xl:grid-cols-2 gap-2.5">
		{#each ps.steps as step (step.line)}
			{@const incoming = stageEdges.filter(e => e.line === step.line)}
			{@const isSelected = selected === step.task}
			<details id={`ps-step-${step.task}`} open={isSelected} class="p-3 border border-shadow bg-background/60" class:chosen-card={isSelected}>
				<summary class="cursor-pointer text-sm font-semibold text-primary">{step.task} · 单批配方</summary>
				<div class="mt-2.5 flex flex-col gap-2 text-xs">
					<SetupBadge setup={step.setup} detailed={true} />
					<p class="font-mono text-secondary leading-relaxed">{step.inputs.map(formatQty).join(" ＋ ")} → {step.outputs.map(formatQty).join("、")}</p>
					{#if incoming.length > 0}
						<div class="flex flex-wrap gap-1.5">
							{#each incoming as edge}
								<a href={`#supply/${edge.name}`} class="px-2 py-0.5 font-mono supply-chip"> {displayName(edge.name)} · {edge.form === "固体" ? "主网取料" : edge.mode} </a>
							{/each}
						</div>
					{/if}
				</div>
			</details>
		{/each}
	</div>
</section>

<style>
/*
 * Text defaults live on the <svg> and are inherited, so the per-role classes below
 * can override them (a ".rx-svg text" rule would outrank every single-class selector).
 */
.rx-svg {
	text-anchor: middle;
	font-family: var(--font-body);
	font-size: 15px;
	font-weight: 600;
	fill: var(--primary-color);
}

.rx-svg a:hover text {
	text-decoration: underline;
}

.svg-idle {
	opacity: 0.35;
}

.svg-bus-box {
	fill: color-mix(in srgb, var(--luv-supply) 12%, var(--background-color));
	stroke: color-mix(in srgb, var(--luv-supply) 55%, transparent);
	stroke-width: 1.5;
}

.svg-bus-text,
.svg-feed-link text {
	fill: var(--luv-ink-supply);
}

.svg-main,
.svg-feed,
.svg-loop,
.svg-gas {
	stroke-width: 2;
	fill: none;
}

.svg-main {
	stroke: var(--luv-ink-accent);
}

.svg-feed {
	stroke: var(--luv-ink-supply);
}

.svg-loop {
	stroke: var(--luv-ink-info);
	stroke-dasharray: 6 4;
}

.svg-gas {
	stroke: var(--luv-ink-warning);
}

.svg-step rect {
	fill: var(--block-color);
	stroke: var(--luv-wire);
	stroke-width: 1.5;
}

.svg-step:hover rect,
.svg-step-active rect {
	stroke: var(--luv-ink-accent);
	stroke-width: 2.2;
	fill: color-mix(in srgb, var(--accent-color) 14%, var(--block-color));
}

.svg-step-title {
	font-size: 16px;
}

.svg-step-sub {
	fill: var(--luv-ink-secondary);
	font-size: 13px;
	font-weight: 400;
}

.svg-step-circuit {
	fill: var(--luv-ink-accent);
	font-family: var(--font-mono);
	font-size: 12.5px;
}

.svg-target-box {
	fill: var(--primary-color);
}

.svg-target-title {
	fill: var(--background-color);
	font-size: 15px;
}

.svg-target-sub {
	fill: var(--background-color);
	opacity: 0.85;
	font-size: 12.5px;
	font-weight: 400;
}

.svg-token {
	fill: var(--luv-ink-accent);
	font-size: 14px;
}

.svg-token-halo {
	paint-order: stroke;
	stroke: var(--background-color);
	stroke-width: 7px;
}

.svg-return {
	fill: var(--luv-ink-info);
	font-size: 14px;
}

.svg-hydrogen {
	fill: var(--luv-ink-warning);
	font-size: 14px;
}

.svg-gas-box {
	fill: color-mix(in srgb, var(--warning-color) 14%, var(--background-color));
	stroke: color-mix(in srgb, var(--warning-color) 55%, transparent);
	stroke-width: 1.5;
}

.chosen-card {
	border-left: 3px solid var(--luv-supply);
	background-color: color-mix(in srgb, var(--luv-supply) 8%, var(--background-color));
}
</style>
