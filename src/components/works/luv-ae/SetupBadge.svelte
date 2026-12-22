<script lang="ts">
import { displayName, formatCircuit, formatCount, getSetupHints, type RecipeSetup } from "$lib/luv-ae";

interface Props {
	setup?: RecipeSetup;
	detailed?: boolean;
	centered?: boolean;
}

let { setup, detailed = false, centered = false }: Props = $props();
let hasSizing = $derived(Boolean(detailed && setup && (setup.minEnergy || setup.recEnergy || setup.fluidHatches || setup.pipeTier)));
</script>

{#if setup}
	<div class="flex flex-col gap-1" class:items-center={centered}>
		<div class="flex flex-wrap items-center gap-1.5 text-xs" class:justify-center={centered}>
			<span class="font-medium text-primary">{displayName(setup.machine)}</span>
			<span class="px-1.5 py-0.5 font-mono text-[0.7rem] font-semibold border" class:circuit-active={setup.circuit != null} class:circuit-empty={setup.circuit == null}>
				{formatCircuit(setup)}
			</span>
			{#each getSetupHints(setup) as hint}
				<span class="px-1.5 py-0.5 font-mono text-[0.7rem] font-medium mode-chip">{displayName(hint)}</span>
			{/each}
			{#if detailed && setup.meta != null}
				<span class="font-mono text-[0.7rem] text-weak cursor-help" title={`GregTech 机器编号：GT ${setup.meta}（可在 NEI 按名称或编号检索）`}>ID: GT {setup.meta}</span>
			{/if}
		</div>
		{#if hasSizing}
			<div class="flex flex-wrap gap-x-3 gap-y-1 text-[0.72rem] font-mono text-secondary leading-relaxed">
				{#if setup.minEnergy || setup.recEnergy}
					<span>
						能源仓：{#if setup.minEnergy}
							最低 <strong class="text-primary">{setup.minEnergy}</strong>
						{/if}{#if setup.minEnergy && setup.recEnergy}
							·
						{/if}{#if setup.recEnergy}
							推荐 <strong class="text-accent">{setup.recEnergy}</strong>
						{/if}{#if setup.eut}
							（{formatCount(setup.eut)} EU/t）
						{/if}
					</span>
				{/if}
				{#if setup.fluidHatches}
					<span>流体仓：{displayName(setup.fluidHatches)}</span>
				{/if}
				{#if setup.pipeTier}
					<span>管道：{displayName(setup.pipeTier)}</span>
				{/if}
			</div>
		{/if}
		{#if detailed && setup.note}
			<p class="text-xs text-warning leading-relaxed">{displayName(setup.note)}</p>
		{/if}
	</div>
{/if}

<style>
.circuit-active {
	background-color: color-mix(in srgb, var(--warning-color) 18%, transparent);
	border-color: color-mix(in srgb, var(--warning-color) 45%, transparent);
	color: var(--luv-ink-warning, var(--warning-color));
}

.circuit-empty {
	background-color: color-mix(in srgb, var(--shadow-color) 45%, transparent);
	border-color: var(--shadow-color);
	color: var(--luv-ink-secondary, var(--secondary-color));
}

.mode-chip {
	background-color: color-mix(in srgb, var(--info-color) 16%, transparent);
	border: 1px solid color-mix(in srgb, var(--info-color) 38%, transparent);
	color: var(--luv-ink-info, var(--info-color));
}
</style>
