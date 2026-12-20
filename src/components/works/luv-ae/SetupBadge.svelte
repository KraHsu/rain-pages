<script lang="ts">
import { formatCircuit, getSetupHints, type RecipeSetup } from "$lib/luv-ae";

interface Props {
	setup?: RecipeSetup;
	detailed?: boolean;
	centered?: boolean;
}

let { setup, detailed = false, centered = false }: Props = $props();
</script>

{#if setup}
	<div class="flex flex-col gap-1" class:items-center={centered}>
		<div class="flex flex-wrap items-center gap-1.5 text-xs" class:justify-center={centered}>
			<span class="font-medium text-primary">{setup.machine}</span>
			<span class="px-1.5 py-0.5 font-mono text-[0.7rem] font-semibold border" class:circuit-active={setup.circuit != null} class:circuit-empty={setup.circuit == null}>
				{formatCircuit(setup)}
			</span>
			{#each getSetupHints(setup) as hint}
				<span class="px-1.5 py-0.5 font-mono text-[0.7rem] font-medium mode-chip">{hint}</span>
			{/each}
			{#if detailed && setup.meta != null}
				<span class="font-mono text-[0.7rem] text-weak">GT {setup.meta}</span>
			{/if}
		</div>
		{#if detailed && setup.note}
			<p class="text-xs text-warning leading-relaxed">{setup.note}</p>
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
