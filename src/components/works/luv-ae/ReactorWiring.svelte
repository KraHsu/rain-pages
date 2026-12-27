<script lang="ts">
import { displayName, type ReactorPlan, type RareEarthStep } from "$lib/luv-ae";

let { plan, steps, selected }: { plan: ReactorPlan; steps: RareEarthStep[]; selected?: number } = $props();
const number = (value: number) => String(value).padStart(2, "0");
</script>

<section class="flex flex-col gap-2 text-xs leading-relaxed" aria-label="整机输入分组">
	<header class="flex flex-wrap items-center justify-between gap-2">
		<h4 class="font-bold">输入仓与输入总线</h4>
		<strong class="font-mono text-accent">{plan.controller == null ? "控制器电路留空" : `全机 ${number(plan.controller)} 号（2718 虚拟 / 控制器实体）`}</strong>
	</header>
	<ul class="flex flex-col gap-1.5">
		{#each plan.groups as group}
			<li class="reactor-group p-2 border border-shadow bg-background" data-paint={group.paint}>
				<div class="flex items-center flex-wrap gap-x-2">
					<strong class="flex items-center gap-1.5"><span class="swatch" aria-hidden="true"></span>{group.paint}</strong>
					{#if group.circuit}
						<strong>虚拟电路 {number(group.circuit)} 号</strong>
					{/if}
					{#if group.optional}
						<strong class="text-warning">选配 · 默认不选料</strong>
					{/if}
				</div>
				{#if group.bus}
					<p>{displayName(group.bus)} · {group.items?.length ? (group.optional ? "启用时选" : "只选") + group.items.map(displayName).join("、") : "物品槽留空，不接 AE"}</p>
				{/if}
				{#if group.fluids.length}
					<p>输入仓 · {group.fluids.map(displayName).join("、")}{group.fluids.length > 1 ? "（各一仓）" : group.bus ? "" : "（两组共用）"}</p>
				{/if}
				<p class="text-secondary">
					{#each group.tasks as line, i}
						{#if i}
							/
						{/if}<span class:text-accent={line === selected}>{displayName(steps.find(step => step.line === line)?.task ?? String(line))}</span>
					{/each}
				</p>
			</li>
		{/each}
	</ul>
	<details class="text-secondary">
		<summary class="text-link cursor-pointer">{plan.groups.some(g => g.paint !== "无色") ? "喷色、洗漆与出液分流" : plan.groups.some(g => g.optional) ? "电路、首充与铕精炼开关" : plan.controller == null ? "输入分离与双电路说明" : "电路、同机回流与防堵说明"}</summary>
		{#each plan.notes as note}
			<p class="mt-1.5">{displayName(note)}</p>
		{/each}
	</details>
</section>

<style>
.reactor-group {
	--paint: var(--shadow-color);
	border-inline-start: 3px solid var(--paint);
}
.reactor-group[data-paint="红色"] {
	--paint: #e15a4b;
}
.reactor-group[data-paint="蓝色"] {
	--paint: #3984f6;
}
.swatch {
	width: 0.75rem;
	height: 0.75rem;
	border: 1px solid currentColor;
	background: var(--paint);
}
.reactor-group[data-paint="无色"] .swatch {
	background: transparent;
	border-style: dashed;
}
</style>
