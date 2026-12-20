<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import { HUB_NAME, PS_REAGENT_PATH, RARE_LINES, SAMPLE_ORE_SUFFIXES, formatCount, type RawOreEntry, type RouteItem, type TopologyData, type TransportBulk } from "$lib/luv-ae";

interface Props {
	db: TopologyData;
	selectedOre: number;
	onSelectStage?: (stage: string) => void;
}

let { db, selectedOre, onSelectStage }: Props = $props();

let searchQuery = $state("");

let itemsMap = $derived(db.routes.items);
let rawByItem = $derived(new Map(db.routes.raw.map(r => [r.item, r])));
let allIds = $derived(Array.from(new Set([...db.routes.raw.map(r => r.item), ...db.routes.lookup])));
let searchIndex = $derived(
	allIds
		.map(id => {
			const it = itemsMap[id];
			if (!it) return null;
			return { id, item: it, text: `${it.name} ${it.id} ${it.tag ?? ""}`.toLowerCase() };
		})
		.filter((v): v is { id: number; item: RouteItem; text: string } => Boolean(v))
);

let searchMatches = $derived.by(() => {
	const q = searchQuery.trim().toLowerCase();
	if (!q) return [];
	return searchIndex.filter(entry => entry.text.includes(q)).slice(0, 60);
});

function pickFirstMatch(event: KeyboardEvent) {
	if (event.key === "Escape") {
		searchQuery = "";
		return;
	}
	const first = searchMatches[0];
	if (event.key !== "Enter" || !first) return;
	event.preventDefault();
	window.location.hash = `ore/${first.item.id}`;
	searchQuery = "";
}

let sampleOres = $derived(SAMPLE_ORE_SUFFIXES.map(s => db.routes.raw.find(o => o.tag === `rawOre${s}`)).filter((v): v is RawOreEntry => Boolean(v)));

interface RecipeBlock {
	type: "recipe";
	stage: string;
	item: RouteItem;
	reagents: { label: string; href?: string; kind: "ps" | "supply" | "tag" }[];
	outputs: {
		name: string;
		amount: string;
		chance: number;
		targetLabel: string;
		targetHref?: string;
		isFluid: boolean;
	}[];
}

interface ContinuationBlock {
	type: "continuation";
	name: string;
	label: string;
	stage: string;
	end: string;
}

interface RareActionBlock {
	type: "rare-action";
	stage: string;
}

/** Washed galena and sphalerite leave the sorted flow for indium extraction through a directed conduit. */
interface IndiumBlock {
	type: "indium";
}

type TraceBlock = RecipeBlock | ContinuationBlock | RareActionBlock | IndiumBlock;

const INDIUM_FEED_TAGS = ["crushedPurifiedGalena", "crushedPurifiedSphalerite"];

let trace = $derived.by(() => {
	const current = itemsMap[selectedOre];
	const rawEntry = rawByItem.get(selectedOre);
	if (!current) {
		return { current: undefined, rawEntry: undefined, path: [] as string[], desc: "", blocks: [] as TraceBlock[], origins: [] as TransportBulk[], infoStage: "" };
	}

	const seen = new Set<number>();
	const paths: string[][] = [];
	const blocks: TraceBlock[] = [];
	let rareStage = "";

	function finishRare(stageName: string, chain: string[]) {
		rareStage = stageName;
		paths.push([...chain, "成品归仓"]);
		blocks.push({ type: "rare-action", stage: stageName });
	}

	function walk(itemId: number, prefix: string[] = []) {
		const item = itemsMap[itemId];
		if (!item) return;
		const stage = item.to;
		const chain = [...prefix, stage];

		if (item.continuation && RARE_LINES[stage]) {
			blocks.push({
				type: "continuation",
				name: item.name,
				label: item.continuation,
				stage,
				end: RARE_LINES[stage].end
			});
			finishRare(stage, chain);
			return;
		}

		if (item.tag && INDIUM_FEED_TAGS.includes(item.tag)) {
			blocks.push({ type: "indium" });
			paths.push([...chain, "特殊处理", "电解", "成品归仓"]);
			return;
		}

		if (!item.outputs.length) {
			paths.push(chain);
			return;
		}
		if (seen.has(itemId)) return;
		seen.add(itemId);

		const stageEdges = db.supply.edges.filter(e => e.to === stage);
		const firstRareLine = stage === "独居石处理" ? db.mono.main[0] : stage === "氟碳镧铈矿处理" ? db.bast.main[0] : undefined;

		const reagents = item.inputs.map(m => {
			const reagent = itemsMap[m.item];
			const edge = stageEdges.find(e => e.id === reagent.id && (!firstRareLine || e.line === firstRareLine));
			const label = `${edge?.name || reagent.name} ${formatCount(m.n)}${reagent.id.startsWith("fluid:") ? " L" : " 份"}`;
			if (reagent.id === "fluid:sodiumpersulfate") {
				return { label: `${label} · 药剂自补`, href: `#${PS_REAGENT_PATH}`, kind: "ps" as const };
			}
			if (edge) {
				return { label: `外部网络 · ${label} → ${edge.task}`, href: `#${edge.url}`, kind: "supply" as const };
			}
			return { label, kind: "tag" as const };
		});

		const outputs = item.outputs.map(o => {
			const outItem = itemsMap[o.item];
			const isFluid = outItem.id.startsWith("fluid:");
			const amount = isFluid ? `${formatCount(o.n)} L` : `×${formatCount(o.n)}`;
			if (o.continuation) {
				return {
					name: outItem.name,
					amount,
					chance: o.chance,
					targetLabel: o.continuation,
					targetHref: `#unit/${stage}`,
					isFluid
				};
			}
			if (o.tank) {
				return {
					name: outItem.name,
					amount,
					chance: o.chance,
					targetLabel: "流体回收",
					isFluid
				};
			}
			return {
				name: outItem.name,
				amount,
				chance: o.chance,
				targetLabel: outItem.to,
				targetHref: db.stages[outItem.to] ? `#unit/${outItem.to}` : outItem.to === HUB_NAME ? "#home" : undefined,
				isFluid
			};
		});

		blocks.push({ type: "recipe", stage, item, reagents, outputs });

		if (RARE_LINES[stage]) {
			finishRare(stage, chain);
			return;
		}
		for (const o of item.outputs) walk(o.item, chain);
	}

	walk(selectedOre);

	const mainPath = (rawEntry ? rawEntry.path : (paths.sort((a, b) => b.length - a.length)[0] ?? [])).filter(x => x !== HUB_NAME);
	const desc = rareStage ? RARE_LINES[rareStage].desc.主线 : rawEntry?.tag === "rawOreRedstone" ? "洗净红石跳过热力离心。粉碎和副粉离心均可获得稀土。" : mainPath.at(-1) === "洗净矿专存" ? "保留洗净矿形态，单独存放。" : "同一环节的副产物可各自流向不同出口。";

	// A terminal material lists where it comes from and which store takes it.
	const origins = !current.outputs.length && !current.continuation ? db.transport.bulk.filter(e => e.items.includes(selectedOre)) : [];

	return {
		current,
		rawEntry,
		path: mainPath,
		desc,
		blocks,
		origins,
		infoStage: rareStage || (db.stages[current.to] ? current.to : origins[0]?.source) || "异常检查"
	};
});

$effect(() => {
	if (trace.infoStage) onSelectStage?.(trace.infoStage);
});
</script>

<div class="flex flex-col">
	<!-- Top Search & Samples Bar -->
	<div class="p-4 border-b border-shadow flex flex-col gap-3 bg-block/40">
		<div class="flex flex-wrap items-center gap-2.5">
			<h3 class="text-base font-bold mr-auto">矿物追踪</h3>
			<input
				type="search"
				bind:value={searchQuery}
				onkeydown={pickFirstMatch}
				aria-label="查矿物，回车选中第一项"
				aria-controls="ore-search-results"
				placeholder="中文名、矿典名或物品 ID…"
				class="w-full sm:w-64 border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary placeholder:text-weak focus:border-primary"
			>
			<select
				aria-label="选择粗矿"
				value={trace.rawEntry?.tag ?? ""}
				onchange={e => {
					const val = (e.currentTarget as HTMLSelectElement).value;
					if (val) window.location.hash = `ore/${val}`;
				}}
				class="w-full sm:w-52 border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary focus:border-primary outline-none"
			>
				<option value="">选择粗矿（{db.routes.raw.length} 种）</option>
				{#each db.routes.raw as ore}
					<option value={ore.tag}>{ore.name}</option>
				{/each}
			</select>
		</div>

		<div class="flex flex-wrap gap-1.5">
			{#each sampleOres as ore (ore.tag)}
				<a href={`#ore/${ore.tag}`} class="btn-tag text-xs font-mono" class:btn-tag-active={trace.rawEntry?.tag === ore.tag}>
					{ore.name.split(" ·")[0]}
				</a>
			{/each}
		</div>

		{#if searchQuery.trim()}
			<div id="ore-search-results" class="max-h-44 overflow-y-auto pt-2 border-t border-dashed border-shadow flex flex-wrap items-center gap-1.5">
				{#if searchMatches.length > 0}
					<span class="text-xs font-mono text-secondary w-full">{searchMatches.length >= 60 ? "前 60 项" : `${searchMatches.length} 项`} · 回车选中第一项</span>
				{/if}
				{#each searchMatches as match, mi (match.id)}
					<a href={`#ore/${match.item.id}`} class="btn-tag text-xs font-mono" class:btn-tag-active={mi === 0} onclick={() => (searchQuery = "")}> {match.item.name} · {match.item.tag || match.item.id} </a>
				{:else}
					<span class="text-xs text-secondary">无匹配物料</span>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Trace Result -->
	{#if trace.current}
		<div class="p-4 sm:p-5 flex flex-col gap-4">
			<div>
				<h2 class="text-xl font-bold">{trace.current.name}</h2>
				{#if trace.current.tag || trace.current.id}
					<p class="text-xs font-mono text-secondary mt-0.5">{trace.current.tag || trace.current.id}</p>
				{/if}
			</div>

			{#if trace.path.length > 0}
				<div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
					{#each trace.path as stepName, idx}
						{#if idx > 0}
							<span class="text-info font-bold">→</span>
						{/if}
						{#if db.stages[stepName]}
							<a href={`#unit/${stepName}`} class="px-2 py-1 border border-accent/40 bg-accent/10 text-primary hover:border-primary transition-colors">
								{stepName}
							</a>
						{:else}
							<span class="px-2 py-1 border border-shadow bg-block text-secondary">{stepName}</span>
						{/if}
					{/each}
				</div>
			{/if}

			<div class="p-3 border-l-2 border-accent bg-block/60 text-xs sm:text-sm text-secondary leading-relaxed">
				{trace.desc}
			</div>

			{#if trace.blocks.length === 0}
				<p class="text-sm text-secondary">{trace.current.to === "异常检查" ? "该物料没有加工入口，留在投料缓冲箱。" : trace.current.to === "流体储罐" ? "进入独立流体储罐。" : "该物料直接送往对应库存。"}</p>
				{#if trace.origins.length > 0}
					<div class="flex flex-col gap-2">
						<h3 class="text-sm font-bold">来源及接收端</h3>
						{#each trace.origins as origin}
							<div class="flex flex-wrap items-center gap-2 p-3 border border-shadow bg-block/40 text-xs font-mono">
								<a href={`#unit/${origin.source}`} class="btn-tag text-xs">{origin.source}</a>
								<span class="text-info">→</span>
								<span class="px-2 py-0.5 border border-shadow bg-background">{origin.via}</span>
								<span class="text-info">→</span>
								{#if db.stages[origin.target]}
									<a href={`#unit/${origin.target}`} class="btn-tag text-xs">{origin.target}</a>
								{:else}
									<span class="px-2 py-0.5 border border-shadow bg-background">{origin.target}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			{:else}
				<div class="trace-chain flex flex-col gap-3">
					{#each trace.blocks as block}
						{#if block.type === "continuation"}
							<div class="trace-step flex flex-wrap items-center gap-2 text-xs font-mono p-3 border border-shadow bg-block/40">
								<span class="px-2 py-0.5 border border-shadow bg-background">{block.name}</span>
								<span class="text-info">→</span>
								<a href={`#unit/${block.stage}`} class="btn-outline text-xs">{block.label}</a>
								<span class="text-info">→</span>
								<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">{block.end}</span>
							</div>
						{:else if block.type === "indium"}
							<div class="trace-step flex flex-col gap-2 p-3 border border-shadow bg-block/40 text-xs">
								<p class="text-secondary leading-relaxed">洗净方铅矿 27 份与洗净闪锌矿 9 份合批，洗净锂云母留存。</p>
								<div class="flex flex-wrap items-center gap-2 font-mono">
									<a href="#unit/洗净矿专存" class="btn-tag text-xs">洗净矿专存</a>
									<span class="text-info">→</span>
									<span class="px-2 py-0.5 border border-shadow bg-background">定向物品导管</span>
									<span class="text-info">→</span>
									<a href="#unit/特殊处理" class="btn-tag text-xs">特殊处理</a>
									<span class="text-info">→</span>
									<span class="px-2 py-0.5 border border-shadow bg-background">铅锌溶液 72,000 L</span>
									<span class="text-info">→</span>
									<a href="#unit/电解" class="btn-tag text-xs">电解</a>
								</div>
								<p class="text-secondary leading-relaxed">每轮产铟粉 1 份。9 批电解另得铅粉 27、银粉 9、锌粉 9、硫粉 36 和普通水 18,000 L。</p>
							</div>
						{:else if block.type === "rare-action"}
							<a href={`#unit/${block.stage}`} class="btn-solid justify-center text-xs"> 查看 {block.stage} 完整路线 → </a>
						{:else}
							<article class="trace-step border border-shadow bg-background/70">
								<header class="px-3.5 py-2.5 bg-block/70 border-b border-shadow flex flex-col gap-1.5">
									<div class="flex flex-wrap items-center gap-2 text-sm">
										{#if db.stages[block.stage]}
											<a href={`#unit/${block.stage}`} class="btn-tag text-xs font-mono">{block.stage}</a>
										{:else}
											<span class="font-mono text-xs text-secondary">{block.stage}</span>
										{/if}
										<strong>{block.item.name} ×{formatCount(block.item.batch)}</strong>
									</div>
									<SetupBadge setup={db.stages[block.stage]?.setup} />
								</header>

								<div class="divide-y divide-shadow/60 text-xs sm:text-sm">
									{#each block.reagents as r}
										<div class="px-3.5 py-2 flex flex-wrap items-center gap-2">
											<span class="font-mono text-xs text-secondary">辅料</span>
											{#if r.href}
												<a href={r.href} class="text-xs font-mono text-link link">{r.label}</a>
											{:else}
												<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-block">{r.label}</span>
											{/if}
										</div>
									{/each}

									{#each block.outputs as o}
										<div class="px-3.5 py-2 flex flex-wrap items-center gap-2">
											<strong class="font-semibold">{o.name} {o.amount}</strong>
											{#if o.chance < 10000}
												<span class="px-1.5 py-0.5 text-[0.7rem] font-mono border border-warning/50 text-warning"> {o.chance / 100}% </span>
											{/if}
											<span class="grow"></span>
											<span class="text-secondary font-mono">→</span>
											{#if o.targetHref}
												<a href={o.targetHref} class="btn-tag text-xs font-mono">{o.targetLabel}</a>
											{:else}
												<span class="px-2 py-0.5 text-xs font-mono border border-shadow bg-block text-secondary">
													{o.targetLabel}
												</span>
											{/if}
										</div>
									{/each}
								</div>
							</article>
						{/if}
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
/* Short wire between consecutive trace blocks so the chain reads top to bottom. */
.trace-step {
	position: relative;
}

.trace-step:not(:first-child)::before {
	content: "";
	position: absolute;
	left: 1.5rem;
	top: calc(-0.75rem - 1px);
	width: 2px;
	height: 0.75rem;
	background-color: var(--luv-wire);
}
</style>
