<script lang="ts">
import Icon from "$components/Icon.svelte";
import { onDestroy, untrack } from "svelte";

interface Props {
	query?: string;
	placeholder?: string;
	onchange?: (query: string) => void;
}

let { query = $bindable(""), placeholder = "搜索名称、简介或标签…", onchange }: Props = $props();

let composing: boolean = false;
let value: string = $state("");
let timer: ReturnType<typeof setTimeout> | undefined;

function commit(next: string) {
	if (query === next) return;
	query = next;
	onchange?.(next);
}

$effect(() => {
	const external = query;
	untrack(() => {
		if (!composing && external !== value) value = external;
	});
});

onDestroy(() => clearTimeout(timer));
</script>

<search class="flex items-center gap-1.5 border-b border-weak py-1 text-weak focus-within:border-primary focus-within:text-primary transition-colors">
	<span aria-hidden="true"><Icon name="lucide--search" size={14} /></span>

	<input
		type="search"
		aria-label="搜索"
		{placeholder}
		bind:value
		oninput={() => {
			if (composing) return;

			clearTimeout(timer);
			timer = setTimeout(() => commit(value), 200);
		}}
		oncompositionstart={() => (composing = true)}
		oncompositionend={() => {
			composing = false;
			clearTimeout(timer);
			commit(value);
		}}
		class="text-inherit placeholder:text-weak w-full text-sm bg-transparent"
	>

	{#if value}
		<button
			type="button"
			aria-label="清除搜索"
			onclick={() => {
				clearTimeout(timer);
				value = "";
				commit("");
			}}
		>
			<Icon name="lucide--x" size={14} />
		</button>
	{/if}
</search>

<style>
input[type="search"]::-webkit-search-decoration,
input[type="search"]::-webkit-search-cancel-button,
input[type="search"]::-webkit-search-results-button,
input[type="search"]::-webkit-search-results-decoration {
	display: none;
}
</style>
