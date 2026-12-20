<script lang="ts">
import { flip } from "svelte/animate";
import Icon from "$components/Icon.svelte";
import Search from "$components/Search.svelte";
import { categoryMeta, modeMeta, type PageCategory, type PageItem } from "$data/catalog";

interface Props {
	items: PageItem[];
	tags: string[];
	showCategoryFilter?: boolean;
	emptyText?: string;
}

let { items, tags: tagList, showCategoryFilter = true, emptyText = "暂无匹配的页面" }: Props = $props();

let initial = $state(true);
let query = $state("");
let selectedCategory = $state<PageCategory | "all">("all");
let selectedTags = $state<string[]>([]);

const categories: { value: PageCategory | "all"; label: string }[] = [
	{ value: "all", label: "全部" },
	{ value: "tool", label: categoryMeta.tool.label },
	{ value: "work", label: categoryMeta.work.label },
	{ value: "experiment", label: categoryMeta.experiment.label }
];

function toggleTag(tag: string, turn?: boolean) {
	const included = selectedTags.includes(tag);
	const next = turn === undefined ? !included : turn;
	selectedTags = next ? (included ? selectedTags : [...selectedTags, tag]) : selectedTags.filter(item => item !== tag);
}

function resetFilters() {
	query = "";
	selectedCategory = "all";
	selectedTags = [];
}

let filtered = $derived.by(() => {
	const q = query.trim().toLowerCase();
	const terms = q ? q.split(/\s+/).filter(Boolean) : [];

	return items.filter(item => {
		if (showCategoryFilter && selectedCategory !== "all" && item.category !== selectedCategory) return false;
		if (!selectedTags.every(tag => item.tags.includes(tag))) return false;
		if (terms.length > 0) {
			const haystack = [item.title, item.description, item.slug, ...item.tags].join(" ").toLowerCase();
			if (!terms.every(term => haystack.includes(term))) return false;
		}
		return true;
	});
});

let hasActiveFilters = $derived(Boolean(query.trim()) || selectedTags.length > 0 || (showCategoryFilter && selectedCategory !== "all"));

$effect(() => {
	if (initial) {
		const params = new URLSearchParams(window.location.search);
		const cat = params.get("cat");
		if (showCategoryFilter && (cat === "tool" || cat === "work" || cat === "experiment")) {
			selectedCategory = cat;
		}
		selectedTags = params.getAll("tag");
		query = params.get("q") || "";
		initial = false;
	} else {
		const url = new URL(window.location.href);
		url.searchParams.delete("cat");
		url.searchParams.delete("tag");
		url.searchParams.delete("q");

		if (showCategoryFilter && selectedCategory !== "all") url.searchParams.set("cat", selectedCategory);
		for (const tag of selectedTags) url.searchParams.append("tag", tag);
		if (query.trim()) url.searchParams.set("q", query.trim());

		if (url.toString() !== window.location.href) {
			window.history.replaceState(null, "", url);
		}
	}
});
</script>

<div class="flex flex-col-reverse sm:flex-row gap-10 grow">
	<section class="flex flex-col gap-6 grow min-w-0">
		{#if showCategoryFilter}
			<div class="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-weak pb-3">
				<div class="flex flex-wrap items-center gap-2 font-mono text-sm">
					{#each categories as cat}
						<button type="button" class="btn-tag" class:btn-tag-active={selectedCategory === cat.value} onclick={() => (selectedCategory = cat.value)}>
							{cat.label}
						</button>
					{/each}
				</div>

				<span class="text-xs font-mono text-secondary"> 共 {filtered.length} / {items.length} 项 </span>
			</div>
		{/if}

		<div class="grid grid-cols-1 md:grid-cols-2 gap-5">
			{#each filtered as item (item.slug)}
				{@const catInfo = categoryMeta[item.category]}
				{@const modeInfo = modeMeta[item.mode]}
				{@const isExternal = item.mode === "external"}
				<article animate:flip={{ duration: 150 }} class="group flex flex-col justify-between gap-3 p-4 border border-shadow bg-block/45 hover:border-primary transition-colors">
					<div class="flex flex-col gap-2">
						<header class="flex items-start justify-between gap-2">
							<div class="flex items-center gap-2 min-w-0">
								{#if item.featured}
									<span class="text-accent shrink-0" aria-hidden="true">
										<Icon name="lucide--flag-triangle-right" size={15} title="置顶" />
									</span>
								{/if}
								{#if item.icon}
									<span class="text-secondary group-hover:text-primary transition-colors shrink-0">
										<Icon name={item.icon} size={17} />
									</span>
								{/if}
								<a href={item.href} target={isExternal ? "_blank" : undefined} rel={isExternal ? "noopener noreferrer" : undefined} class="font-semibold text-base text-primary link truncate">
									{item.title}
								</a>
							</div>

							<span class="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 text-[0.7rem] font-mono text-secondary border border-shadow bg-background/70" title={modeInfo.title}>
								<Icon name={modeInfo.icon} size={12} />
								<span>{modeInfo.label}</span>
							</span>
						</header>

						<p class="text-sm text-secondary leading-relaxed line-clamp-2">{item.description}</p>
					</div>

					<footer class="flex items-center justify-between gap-2 pt-2 border-t border-dashed border-shadow/80 text-xs font-mono">
						<div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
							<span class="text-accent">{catInfo.label}</span>
							{#each item.tags as tag}
								<button type="button" onclick={() => toggleTag(tag, true)} class="text-secondary hover:text-primary transition-colors">#{tag}</button>
							{/each}
						</div>

						<a href={item.href} target={isExternal ? "_blank" : undefined} rel={isExternal ? "noopener noreferrer" : undefined} class="shrink-0 inline-flex items-center gap-1 text-secondary group-hover:text-primary transition-colors" aria-label={`打开 ${item.title}`}>
							<span>打开</span>
							<Icon name={isExternal ? "lucide--arrow-up-right" : "lucide--arrow-right"} size={13} />
						</a>
					</footer>
				</article>
			{:else}
				<div class="col-span-full py-16 flex flex-col items-center justify-center gap-3 text-center text-secondary">
					<Icon name="lucide--inbox" size={28} />
					<p class="font-bold text-lg">{emptyText}</p>
					{#if hasActiveFilters}
						<button type="button" class="btn-outline text-xs" onclick={resetFilters}>
							<Icon name="lucide--rotate-ccw" size={13} />
							<span>重置筛选</span>
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</section>

	<aside class="sm:basis-52 shrink-0 flex flex-col gap-5">
		<Search bind:query />

		{#if tagList.length > 0}
			<section class="flex flex-col gap-2">
				<div class="flex items-center justify-between">
					<h4 class="text-base font-bold">标签</h4>
					{#if hasActiveFilters}
						<button type="button" onclick={resetFilters} class="text-xs font-mono text-secondary hover:text-primary link">清空</button>
					{/if}
				</div>
				<div class="flex flex-wrap gap-1.5">
					{#each tagList as tag (tag)}
						<button type="button" class="btn-tag" class:btn-tag-active={selectedTags.includes(tag)} onclick={() => toggleTag(tag)}>
							{tag}
						</button>
					{/each}
				</div>
			</section>
		{/if}
	</aside>
</div>
