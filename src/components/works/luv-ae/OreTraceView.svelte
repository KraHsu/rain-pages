<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import {
	BAST_STAGE,
	ELECTRO_STAGE,
	HUB_NAME,
	INDIUM_STAGE,
	MONO_STAGE,
	PS_REAGENT_PATH,
	RARE_LINES,
	SAMPLE_ORE_SUFFIXES,
	STOCK_STAGE,
	calculateOreYield,
	deviceUrl,
	displayName,
	endpointUrl,
	formatChance,
	formatCount,
	formatQty,
	formatYieldQty,
	itemSearchScore,
	transportRef,
	type OreYieldEntry,
	type RawOreEntry,
	type RecipeSetup,
	type RouteItem,
	type TopologyData,
	type TransportBulk,
	type TransportNode
} from "$lib/luv-ae";

interface Props {
	db: TopologyData;
	selectedOre: number;
	onSelectStage?: (stage: string) => void;
}

let { db, selectedOre, onSelectStage }: Props = $props();

let searchQuery = $state("");

let itemsMap = $derived(db.routes.items);
let rawByItem = $derived(new Map(db.routes.raw.map(r => [r.item, r])));
let lookupSet = $derived(new Set(db.routes.lookup));
// Keep raw ores first, then include terminal products and the stock-only recipes.
let searchEntries = $derived.by(() => {
	const entries = new Map<string, { item: Pick<RouteItem, "id" | "name" | "tag">; url: string }>();
	for (const index of [...db.routes.raw.map(r => r.item), ...db.routes.lookup, ...itemsMap.keys()]) {
		const item = itemsMap[index];
		if (item && !entries.has(item.id)) entries.set(item.id, { item, url: `ore/${item.id}` });
	}
	// Special-line intermediates without a trace link to their first recorded producer.
	for (const edge of db.transport.edges) {
		if (edge.fluid || entries.has(edge.id) || !db.transport.nodes[edge.src]) continue;
		const url = endpointUrl(db, edge.src);
		if (url) entries.set(edge.id, { item: edge, url });
	}
	return Array.from(entries.values());
});

let searchMatches = $derived.by(() => {
	const q = searchQuery.trim().toLowerCase();
	if (!q) return [];
	const matches = [];
	for (const { item, url } of searchEntries) {
		const score = itemSearchScore(db.routes, item, q);
		if (score) matches.push({ item, url, score });
	}
	return matches.sort((a, b) => b.score - a.score).slice(0, 60);
});

function pickFirstMatch(event: KeyboardEvent) {
	if (event.key === "Escape") {
		searchQuery = "";
		return;
	}
	const first = searchMatches[0];
	if (event.key !== "Enter" || !first) return;
	event.preventDefault();
	window.location.hash = first.url;
	searchQuery = "";
}

const RECOVERY_ORES = ["Antimony", "Thorium", "Pitchblende", "Uraninite", "DeepIron", "Tantalite"];
const SAMPLE_GROUPS = [
	{ label: "常用示例", suffixes: SAMPLE_ORE_SUFFIXES.filter(s => !RECOVERY_ORES.includes(s)) },
	{ label: "浸洗与离心", suffixes: RECOVERY_ORES }
];
let sampleGroups = $derived(
	SAMPLE_GROUPS.map(({ label, suffixes }) => ({
		label,
		ores: suffixes.map(s => db.routes.raw.find(o => o.tag === `rawOre${s}`)).filter((v): v is RawOreEntry => Boolean(v))
	}))
);

interface RecipeBlock {
	type: "recipe";
	stage: string;
	item: RouteItem;
	electro?: { ref: string; receiver: TransportNode; setup?: RecipeSetup };
	reagents: { label: string; href?: string; kind: "ps" | "supply" | "tag" }[];
	outputs: {
		name: string;
		traceHref?: string;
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

/** Washed galena and sphalerite are allocated together for indium extraction. */
interface IndiumBlock {
	type: "indium";
}

type TraceBlock = RecipeBlock | ContinuationBlock | RareActionBlock | IndiumBlock;

const INDIUM_FEED_TAGS = ["crushedPurifiedGalena", "crushedPurifiedSphalerite"];

// Use registry IDs: special lines can spell the same powder differently.
// A withdrawal is a separate demand, not a guaranteed continuation of a batch.
let transfers = $derived([...db.transport.edges, ...db.transport.pipes, ...db.transport.feeds].filter(e => e.id === itemsMap[selectedOre]?.id));
let receipts = $derived(transfers.filter(e => e.via !== "主网补库" && (e.target === STOCK_STAGE || e.target === "垃圾桶" || (e.target === ELECTRO_STAGE && itemsMap[selectedOre]?.to === ELECTRO_STAGE) || (e.target === "脱水" && itemsMap[selectedOre]?.to === "脱水"))));
let replenishments = $derived(transfers.filter(e => e.via === "主网补库"));
let draws = $derived(transfers.filter(e => e.via.endsWith("按需取用")));

// The stage's default setup is for lead-zinc solution. Match the powder to its
// own single-input electrolysis recipe regardless of where the powder came from.
function electroFor(item: RouteItem): RecipeBlock["electro"] {
	if (item.to !== ELECTRO_STAGE) return;
	for (const [stage, list] of [
		[MONO_STAGE, db.mono.steps],
		[BAST_STAGE, db.bast.steps],
		[ELECTRO_STAGE, db.indium.steps]
	] as const) {
		for (const step of list) {
			if (step.inputs.length !== 1 || step.inputs[0].id !== item.id) continue;
			const ref = transportRef(stage, step.line);
			const receiver = db.transport.nodes[ref];
			if (receiver?.host === ELECTRO_STAGE) return { ref, receiver, setup: step.setup };
		}
	}
}

let trace = $derived.by(() => {
	const current = itemsMap[selectedOre];
	const rawEntry = rawByItem.get(selectedOre);
	if (!current) {
		return {
			current: undefined,
			rawEntry: undefined,
			path: [] as string[],
			desc: "",
			blocks: [] as TraceBlock[],
			yields: [] as OreYieldEntry[],
			origins: [] as TransportBulk[],
			infoStage: ""
		};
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
				name: displayName(item.name),
				label: item.continuation,
				stage,
				end: displayName(RARE_LINES[stage].end)
			});
			finishRare(stage, chain);
			return;
		}

		if (item.tag && INDIUM_FEED_TAGS.includes(item.tag)) {
			blocks.push({ type: "indium" });
			paths.push(stage === INDIUM_STAGE ? [...chain, ELECTRO_STAGE, STOCK_STAGE] : [...chain, INDIUM_STAGE, ELECTRO_STAGE, STOCK_STAGE]);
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
			const label = `${displayName(edge?.name || reagent.name)} ${formatCount(m.n)}${reagent.id.startsWith("fluid:") ? " L" : " 份"}`;
			if (reagent.id === "fluid:sodiumpersulfate") {
				return { label: `${label} · 药剂自补`, href: `#${PS_REAGENT_PATH}`, kind: "ps" as const };
			}
			if (edge) {
				return { label: `外部网络 · ${label} → ${displayName(edge.task)}`, href: `#${edge.url}`, kind: "supply" as const };
			}
			return { label, kind: "tag" as const };
		});

		const outputs = item.outputs.map(o => {
			const outItem = itemsMap[o.item];
			const isFluid = outItem.id.startsWith("fluid:");
			const amount = isFluid ? `${formatCount(o.n)} L` : `×${formatCount(o.n)}`;
			if (o.continuation) {
				return {
					name: displayName(outItem.name),
					amount,
					chance: o.chance,
					targetLabel: o.continuation,
					targetHref: `#unit/${stage}`,
					isFluid
				};
			}
			if (o.tank) {
				return {
					name: displayName(outItem.name),
					amount,
					chance: o.chance,
					targetLabel: "流体回收",
					isFluid
				};
			}
			const electro = electroFor(outItem);
			return {
				name: displayName(outItem.name),
				traceHref: outItem.to === STOCK_STAGE || outItem.to === INDIUM_STAGE || electro || lookupSet.has(o.item) ? `#ore/${outItem.id}` : undefined,
				amount,
				chance: o.chance,
				targetLabel: electro ? `${outItem.to} · ${displayName(electro.receiver.task)}` : outItem.to,
				targetHref: electro ? `#${deviceUrl(db, electro.ref)}` : db.stages[outItem.to] ? `#unit/${outItem.to}` : outItem.to === HUB_NAME ? "#home" : undefined,
				isFluid
			};
		});

		blocks.push({ type: "recipe", stage, item, electro: electroFor(item), reagents, outputs });

		if (RARE_LINES[stage]) {
			finishRare(stage, chain);
			return;
		}
		for (const o of item.outputs) walk(o.item, chain);
	}

	walk(selectedOre);

	const mainPath = (rawEntry ? rawEntry.path : (paths.sort((a, b) => b.length - a.length)[0] ?? [])).filter(x => x !== HUB_NAME);
	let desc = "同一环节的副产物可各自流向不同出口。";
	if (current.id === "gregtech:gt.metaitem.01:2873") desc = "沥青铀矿经分拣主网回流副粉离心，由子网手动存储输入总线（ME）（GT 2718）按 5 份一批二次离心，产 3 份晶质铀矿粉、1 份钍粉与 1 份铅粉。";
	else if (current.id === "gregtech:gt.metaitem.01:2922") desc = "晶质铀矿粉不作进一步离心，经分拣主网送入成品归仓保留，用于合成特种陶瓷粉。";
	else if (["HardcoreEnderExpansion:end_powder:0", "HardcoreEnderExpansion:igneous_rock:0", "HardcoreEnderExpansion:stardust:0"].includes(current.id)) desc = "该物品无矿典标签，经成品归仓第 2 只只写 ME存储总线（3 件实物白名单）直接送入成品库存。";
	else if (current.to === INDIUM_STAGE) desc = "经特殊处理矿典过滤卡直收至特殊处理子网（方铅矿、闪锌矿分箱存放），由大型化学反应釜 1 号子网 GT 2718 按 27∶9 合批提铟。";
	else if (current.to === STOCK_STAGE) desc = draws.length ? "成品先归仓。接收工序按配方从库存取用，余量保留在仓内。" : "成品经 AE 主网送入成品库存。";
	else if (current.to === ELECTRO_STAGE) desc = "待电解整粉经 AE 主网统一送到电解 2 号（独居石、方钍石、烧绿石、氧化铈（III）、氧化铕、氧化钕、氯化镧、硝酸铽 8 种粉共用同一台）。";
	else if (rareStage) desc = RARE_LINES[rareStage].desc.主线;
	else if (rawEntry?.tag === "rawOreRedstone") desc = "洗净的红石矿石跳过热力离心。粉碎和副粉离心均可获得稀土。";
	else if (rawEntry?.tag === "rawOreLepidolite" || current.tag === "crushedPurifiedLepidolite") desc = "洗净的锂云母矿石送酸氢浸洗，用氢氯酸（1,000 L/份）浸洗产氯化锂粉、冰晶石粉与岩盐（各 80%）直归成品仓。";
	else if (rawEntry?.tag === "rawOreRareEarthI" || current.tag === "crushedRareEarthI") desc = "粉碎的稀土（I）矿石跳过蒸馏水洗与热力离心，直接走末段粉碎 → 副粉离心（磨磨离），每 100 粗矿可副产 22.22 份钇粉。";

	// Preserve ordinary sources alongside the special-line sources of the same powder.
	const origins = current.to === ELECTRO_STAGE || (!current.outputs.length && !current.continuation) || (!rawEntry && lookupSet.has(selectedOre)) ? db.transport.bulk.filter(e => e.items.includes(selectedOre)) : [];
	const yields = blocks.some(b => b.type === "recipe") ? calculateOreYield(db.routes, selectedOre, 100) : [];

	return {
		current,
		rawEntry,
		path: mainPath,
		desc,
		blocks,
		yields,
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
				placeholder="游戏名、旧名、矿典名或物品 ID…"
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
					<option value={ore.tag}>{displayName(ore.name)}</option>
				{/each}
			</select>
		</div>

		{#each sampleGroups as group (group.label)}
			<div class="flex flex-wrap items-center gap-1.5">
				<span class="text-xs text-secondary min-w-16">{group.label}</span>
				{#each group.ores as ore (ore.tag)}
					<a href={`#ore/${ore.tag}`} class="btn-tag text-xs font-mono" class:btn-tag-active={trace.rawEntry?.tag === ore.tag}>
						{displayName(ore.name)}
					</a>
				{/each}
			</div>
		{/each}

		{#if searchQuery.trim()}
			<div id="ore-search-results" class="max-h-44 overflow-y-auto pt-2 border-t border-dashed border-shadow flex flex-wrap items-center gap-1.5">
				{#if searchMatches.length > 0}
					<span class="text-xs font-mono text-secondary w-full">{searchMatches.length >= 60 ? "前 60 项" : `${searchMatches.length} 项`} · 回车选中第一项</span>
				{/if}
				{#each searchMatches as match, mi (match.item.id)}
					<a href={`#${match.url}`} class="btn-tag text-xs font-mono max-w-full wrap-anywhere" class:btn-tag-active={mi === 0} onclick={() => (searchQuery = "")}> {displayName(match.item.name)} · {match.item.tag || match.item.id} </a>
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
				<h2 class="text-xl font-bold">{displayName(trace.current.name)}</h2>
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
				{displayName(trace.rawEntry?.note || trace.desc)}
			</div>

			{#if trace.yields.length > 0}
				<div class="p-3 border border-shadow bg-block/40 flex flex-col gap-2">
					<div class="flex flex-wrap items-baseline justify-between gap-2">
						<h3 class="text-xs font-mono font-bold text-secondary">每 100 份期望产出</h3>
						<span class="text-[0.7rem] font-mono text-weak">按当前矿处路线全段折算（含副产与二次离心）</span>
					</div>
					<div class="flex flex-wrap gap-1.5 text-xs font-mono">
						{#each trace.yields as y (`${y.item}-${y.continuation ?? ""}`)}
							{@const amountText = y.fluid ? `${formatYieldQty(y.qty)} L` : `×${formatYieldQty(y.qty)}`}
							{#if !y.fluid && (y.to === STOCK_STAGE || y.to === INDIUM_STAGE || lookupSet.has(y.item))}
								<a href={`#ore/${y.id}`} class="inline-flex items-center gap-1.5 px-2 py-1 border border-shadow bg-background hover:border-primary transition-colors" title="追踪这项产物">
									<strong class="text-primary">{displayName(y.name)}</strong>
									<span class="text-accent">{amountText}</span>
									{#if y.continuation}
										<span class="text-[0.7rem] text-secondary">→ {y.continuation}</span>
									{/if}
								</a>
							{:else}
								<span class="inline-flex items-center gap-1.5 px-2 py-1 border border-shadow bg-background">
									<strong class="text-primary">{displayName(y.name)}</strong>
									<span class="text-accent">{amountText}</span>
									{#if y.continuation}
										<span class="text-[0.7rem] text-secondary">→ {y.continuation}</span>
									{/if}
								</span>
							{/if}
						{/each}
					</div>
				</div>
			{/if}

			{#if !trace.blocks.length && trace.current.to !== STOCK_STAGE}
				<p class="text-sm text-secondary">
					{trace.current.to === "异常检查" ? "该物料没有加工入口，留在投料缓冲箱。" : trace.current.to === "流体储罐" || trace.current.to === "流体回收" ? "进入流体回收储罐。" : "该物料直接送往对应库存。"}
				</p>
			{/if}
			{#if trace.origins.length || receipts.length}
				<div class="flex flex-col gap-2">
					<h3 class="text-sm font-bold">来源及接收端</h3>
					{#each trace.origins as origin}
						{@const held = origin.target === "异常检查"}
						<div class="flex flex-wrap items-center gap-2 p-3 border border-shadow bg-block/40 text-xs font-mono">
							<a href={`#${endpointUrl(db, origin.source)}`} class="btn-tag text-xs">{held ? "统一投料" : origin.source}</a>
							<span class="text-info">→</span>
							<span class="px-2 py-0.5 border border-shadow bg-background">{held ? "不入网" : origin.source === origin.target && origin.via === "主网分拣" ? "主网分拣 · 回流" : origin.via}</span>
							<span class="text-info">→</span>
							{#if db.stages[origin.target]}
								<a href={`#unit/${origin.target}`} class="btn-tag text-xs">{origin.target}</a>
							{:else}
								<span class="px-2 py-0.5 border border-shadow bg-background">{origin.target}</span>
							{/if}
						</div>
					{/each}
					{#each receipts as receipt}
						{@const sender = db.transport.nodes[receipt.src]}
						<div class="flex flex-wrap items-center gap-2 p-3 border border-shadow bg-block/40 text-xs font-mono">
							<a href={`#${endpointUrl(db, receipt.src)}`} class="btn-tag text-xs">{receipt.source}{sender ? ` · ${displayName(sender.task)}` : ""}</a>
							<span>每批产 {formatQty(receipt.fluid, receipt.qty)}{formatChance(receipt.chance)}</span>
							<span class="text-info">→</span>
							<a href={`#${endpointUrl(db, receipt.dst)}`} class="btn-tag text-xs">{receipt.recover ? "余量归仓" : displayName(db.transport.nodes[receipt.dst]?.task ?? receipt.target)}</a>
							{#if receipt.note}
								<p class="w-full text-secondary">{displayName(receipt.note)}</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if replenishments.length}
				<div class="flex flex-col gap-2">
					<h3 class="text-sm font-bold">主网补库</h3>
					{#each replenishments as feed}
						{@const consumer = feed.consumerRef ? db.transport.nodes[feed.consumerRef] : undefined}
						{@const consumerUrl = feed.consumerRef ? endpointUrl(db, feed.consumerRef) : (consumer?.url ?? "")}
						<div class="flex flex-wrap items-center gap-2 p-3 border border-shadow bg-block/40 text-xs font-mono">
							<a href={`#supply/${feed.name}`} class="btn-tag text-xs">{feed.source} · {feed.mode}</a>
							<span class="text-info">→</span>
							<a href="#home" class="btn-tag text-xs">{HUB_NAME}</a>
							<span class="text-info">→</span>
							<a href={`#unit/${STOCK_STAGE}`} class="btn-tag text-xs">{STOCK_STAGE}</a>
							{#if consumer}
								<span>供 <a href={`#${consumerUrl || consumer.url}`} class="link text-link">{consumer.host} · {displayName(consumer.task)}</a></span>
							{/if}
							{#if feed.note}
								<p class="w-full text-secondary">{displayName(feed.note)}</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if draws.length}
				<div class="flex flex-col gap-2">
					<h3 class="text-sm font-bold">{draws[0].via}</h3>
					{#each draws as draw}
						{@const receiver = db.transport.nodes[draw.dst]}
						<div class="flex flex-wrap items-center gap-2 p-3 border border-shadow bg-block/40 text-xs font-mono">
							<a href={`#unit/${draw.source}`} class="btn-tag text-xs">{draw.source}</a>
							<span class="text-info">→</span>
							<a href="#home" class="btn-tag text-xs">{HUB_NAME}</a>
							<span class="text-info">→</span>
							<a href={`#${endpointUrl(db, draw.dst)}`} class="btn-tag text-xs">{draw.target}{receiver ? ` · ${displayName(receiver.task)}` : ""}</a>
							<span>每批取 {formatQty(draw.fluid, draw.demand ?? draw.qty)}</span>
							{#if draw.note}
								<p class="w-full text-secondary">{displayName(draw.note)}</p>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#if trace.blocks.length}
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
								<p class="text-secondary leading-relaxed">洗净的方铅矿矿石 27 份与洗净的闪锌矿矿石 9 份由特殊处理矿典过滤卡直收至特殊处理子网双箱缓冲，经子网 GT 2718 合批浸出。</p>
								<div class="flex flex-wrap items-center gap-2 font-mono">
									<a href="#unit/特殊处理" class="btn-tag text-xs">特殊处理</a>
									<span class="text-info">→</span>
									<span class="px-2 py-0.5 border border-shadow bg-background">铅锌溶液 72,000 L</span>
									<span class="text-info">→</span>
									<a href="#unit/电解" class="btn-tag text-xs">电解</a>
									<span class="text-info">→</span>
									<a href="#unit/成品归仓" class="btn-tag text-xs">成品归仓</a>
								</div>
								<p class="text-secondary leading-relaxed">铝粉置换每轮产铟粉 1 份（回主网归仓）。9 批电解另得铅粉 27、银粉 9、锌粉 9、硫粉 36 和水 18,000 L。</p>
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
										<strong>{displayName(block.item.name)} ×{formatCount(block.item.batch)}</strong>
									</div>
									{#if block.electro}
										{@const node = block.electro.receiver}
										<a href={`#${deviceUrl(db, block.electro.ref)}`} class="link text-link text-xs font-mono self-start">{node.machine} {node.deviceNo} 号 · {displayName(node.task)} ↗</a>
									{/if}
									<SetupBadge setup={block.electro?.setup ?? db.stages[block.stage]?.setup} />
									{#if block.item.note}
										<p class="text-xs text-secondary leading-relaxed">{displayName(block.item.note)}</p>
									{/if}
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
											{#if o.traceHref}
												<a href={o.traceHref} class="font-semibold link" title="追踪这项物料">{o.name} {o.amount}</a>
											{:else}
												<strong class="font-semibold">{o.name} {o.amount}</strong>
											{/if}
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
