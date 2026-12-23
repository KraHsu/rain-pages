<script lang="ts">
import { ELECTRO_STAGE, EXTERNAL_NAME, LINK_MODES, RECOVERY_NAME, STOCK_STAGE, displayName, endpointUrl, formatChance, formatQty, itemSearchScore, subnetPath, type TopologyData, type TransportBulk, type TransportEdge } from "$lib/luv-ae";

interface Props {
	db: TopologyData;
	mode?: string;
	stageFilter?: string;
}

let { db, mode = "", stageFilter = "" }: Props = $props();

let query = $state("");
let openBulk = $state<string[]>([]);

let tr = $derived(db.transport);
let activeMode = $derived(LINK_MODES.some(m => m.key === mode) ? mode : "管道");
let activeScope = $derived(db.stages[stageFilter] ? stageFilter : "");
let allEdges = $derived([...tr.edges, ...tr.pipes, ...tr.feeds]);
let powderIds = $derived(new Set(db.routes.items.filter(item => item.to === ELECTRO_STAGE).map(item => item.id)));

const isBranch = (e: TransportEdge) => Boolean(db.stages[e.source] && db.stages[e.target] && e.source !== e.target);
const isDraw = (e: TransportEdge) => e.via.endsWith("按需取用");
const isStock = (e: TransportEdge) => e.target === STOCK_STAGE || isDraw(e);
const STORES = [STOCK_STAGE, "洗净矿专存", "流体储罐", RECOVERY_NAME];

function rowKind(e: TransportEdge): string {
	if (e.fluid) return "pipe";
	if (isDraw(e)) return "draw";
	if (e.via === "主网补库") return "feed";
	if (e.via === "子网物品" && db.stages[e.source]?.network.itemSubnet) return "subnet";
	return "item";
}

function routeLabel(e: TransportEdge): string {
	const path = subnetPath(db, e);
	if (path) return path;
	if (isDraw(e)) return `${e.via} · AE 主网`;
	if (e.target === STOCK_STAGE && e.via === "主网分拣") return e.recover ? "主网归仓 · 余量" : "主网归仓";
	return e.via + (e.recover ? " · 余量" : e.mode ? ` · ${e.mode}` : "");
}

const linkUrl = (m: string, g: string) => `#links/${m}${g ? `/${g}` : ""}`;

let result = $derived.by(() => {
	const q = query.trim().toLowerCase();
	const match = (x: unknown) =>
		String(x ?? "")
			.toLowerCase()
			.includes(q);
	const onPath = (e: { source: string; target: string; consumer?: string }) => !activeScope || e.source === activeScope || e.target === activeScope || e.consumer === activeScope;
	const accept = (e: TransportEdge) => {
		if (!onPath(e)) return false;
		if (activeMode === "管道") return isBranch(e) && e.fluid;
		if (activeMode === "物品") return !e.fluid && (isBranch(e) || e.via === "主网补库");
		if (activeMode === "环节内") return e.source === e.target;
		if (activeMode === "外供") return e.source === EXTERNAL_NAME;
		if (activeMode === "回收") return STORES.includes(e.target) || isDraw(e);
		return true;
	};
	const records = allEdges.filter(accept).filter(e => {
		if (!q || itemSearchScore(db.routes, e, q)) return true;
		const consumer = e.consumerRef ? tr.nodes[e.consumerRef] : undefined;
		return [e.source, e.target, e.via, routeLabel(e), e.consumer, consumer?.task, consumer?.device, tr.nodes[e.src]?.task, tr.nodes[e.dst]?.task, tr.nodes[e.src]?.device, tr.nodes[e.dst]?.device].some(match);
	});
	const bulkMode = (e: TransportBulk) => activeMode === "全部" || (activeMode === "物品" && e.via !== "独立管道" && e.target !== "异常检查") || (activeMode === "环节内" && e.source === e.target) || (activeMode === "回收" && STORES.includes(e.target));
	const score = (i: number) => itemSearchScore(db.routes, db.routes.items[i], q);
	const bulk = tr.bulk
		.filter(e => onPath(e) && bulkMode(e))
		.map(e => {
			if (!q) return e;
			const wholeGroup = [e.source, e.target, e.via, e.target === STOCK_STAGE ? "主网归仓" : "", e.source === e.target && e.via === "主网分拣" ? "主网回流" : "", machineOf(e.source), machineOf(e.target)].some(match);
			const items = e.items.filter(i => wholeGroup || score(i)).sort((a, b) => score(b) - score(a));
			return { ...e, items };
		})
		.filter(e => e.items.length);
	if (q) {
		records.sort((a, b) => itemSearchScore(db.routes, b, q) - itemSearchScore(db.routes, a, q));
		bulk.sort((a, b) => score(b.items[0]) - score(a.items[0]));
	}
	return { records, bulk };
});

function machineOf(key: string): string {
	const node = tr.nodes[key];
	return node ? `${node.machine} ${node.deviceNo} 号` : (db.stages[key]?.network.machine ?? "");
}

interface End {
	title: string;
	unit: string;
	device: string;
	href: string;
}

function endOf(key: string, stage: string): End {
	const node = tr.nodes[key];
	if (key === "异常检查") return { title: "源端留存", unit: "异常检查", device: "", href: "#unit/异常检查" };
	const title = displayName(node ? node.host : stage);
	const unit = displayName(node ? node.task : key === stage ? (db.stages[key]?.network.machine ?? "") : key);
	const url = stage === EXTERNAL_NAME ? "supply" : endpointUrl(db, key);
	return { title, unit: unit !== title ? unit : "", device: node ? displayName(machineOf(key)) : "", href: url ? `#${url}` : "" };
}

function senderOf(e: TransportEdge): End {
	if (e.source === EXTERNAL_NAME) return { title: EXTERNAL_NAME, unit: e.mode ?? "", device: "", href: `#supply/${e.name}` };
	return endOf(e.src, e.source);
}

function rateOf(e: TransportEdge): string {
	if (isDraw(e)) return `每批取 ${formatQty(e.fluid, e.demand ?? e.qty)}`;
	if (e.via === "主网补库") return "按库存缺口补入";
	const supplied = e.source === EXTERNAL_NAME || !tr.nodes[e.src];
	if (supplied) return `用 ${formatQty(e.fluid, e.demand ?? e.qty)}`;
	return `产 ${formatQty(e.fluid, e.qty)}${formatChance(e.chance)}${e.demand ? ` / 用 ${formatQty(e.fluid, e.demand)}` : ""}`;
}

function bulkSummary(e: TransportBulk): string {
	const names = e.items.map(i => displayName(db.routes.items[i].name));
	return names.length <= 4 ? names.join("、") : `${names.slice(0, 3).join("、")}等 ${names.length} 种`;
}

function toggleBulk(key: string, open: boolean) {
	openBulk = open ? [...openBulk, key] : openBulk.filter(k => k !== key);
}
</script>

{#snippet endCard(end: End)}
	{#if end.href}
		<a href={end.href} class="luv-link-end transition-colors">
			<strong class="font-semibold text-primary truncate">{end.title}</strong>
			{#if end.unit}
				<span class="text-secondary truncate">{end.unit}</span>
			{/if}
			{#if end.device}
				<small class="font-mono text-[0.7rem] text-secondary truncate">{end.device}</small>
			{/if}
		</a>
	{:else}
		<div class="luv-link-end">
			<strong class="font-semibold text-primary truncate">{end.title}</strong>
			{#if end.unit}
				<span class="text-secondary truncate">{end.unit}</span>
			{/if}
		</div>
	{/if}
{/snippet}

<div class="flex flex-col">
	<div class="p-4 border-b border-shadow flex flex-col gap-3 bg-block/40">
		<div class="flex flex-wrap items-center gap-2.5">
			<h2 class="text-base font-bold mr-auto">物料连线</h2>
			<input type="search" bind:value={query} aria-label="筛选物料、机器或工序" placeholder="物料、机器或工序…" class="w-full sm:w-56 border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary placeholder:text-weak focus:border-primary">
			<select aria-label="按设备所在环节筛选" value={activeScope} onchange={e => (window.location.hash = linkUrl(activeMode, (e.currentTarget as HTMLSelectElement).value))} class="border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary focus:border-primary outline-none">
				<option value="">全部环节</option>
				{#each Object.keys(db.stages) as g}
					<option value={g}>{g}</option>
				{/each}
			</select>
		</div>
		<div class="flex flex-wrap gap-1.5 font-mono text-xs">
			{#each LINK_MODES as m}
				<a href={linkUrl(m.key, activeScope)} class="btn-tag text-xs" class:btn-tag-active={m.key === activeMode} aria-current={m.key === activeMode ? "true" : undefined}>{m.title}</a>
			{/each}
		</div>
	</div>

	<div class="p-4 sm:p-5 flex flex-col gap-2.5">
		<div class="flex flex-wrap items-center gap-2 text-xs font-mono">
			<span class="bp-key" data-kind="pipe"><span class="bp-key-line" aria-hidden="true"></span>独立管道</span>
			<span class="bp-key" data-kind="item"><span class="bp-key-line" aria-hidden="true"></span>AE 主网物品</span>
			<span class="bp-key" data-kind="subnet"><span class="bp-key-line" aria-hidden="true"></span>子网周转</span>
			<span class="bp-key" data-kind="draw"><span class="bp-key-line" aria-hidden="true"></span>主网只读取料</span>
			<span class="bp-key" data-kind="feed"><span class="bp-key-line" aria-hidden="true"></span>主网固体补库</span>
			<span class="grow"></span>
			<span class="text-secondary" role="status">{result.records.length} 条工序连线 · {result.bulk.length} 组常规分流</span>
		</div>

		{#if result.records.length === 0 && result.bulk.length === 0}
			<p class="p-3 border-l-2 border-accent bg-block/50 text-xs text-secondary">当前筛选没有连线。可切换到「全部」查看。</p>
		{/if}

		{#each result.records as e}
			{@const consumer = e.consumerRef ? tr.nodes[e.consumerRef] : undefined}
			{@const consumerUrl = e.consumerRef ? endpointUrl(db, e.consumerRef) : (consumer?.url ?? "")}
			<div class="luv-link-row" data-kind={rowKind(e)}>
				{@render endCard(senderOf(e))}
				<div class="luv-link-carrier">
					<small class="font-mono text-[0.7rem]">{routeLabel(e)}</small>
					{#if isStock(e) || powderIds.has(e.id)}
						<a href={`#ore/${e.id}`} class="font-semibold link" title="追踪这项物料">{displayName(e.name)}</a>
					{:else}
						<strong class="font-semibold">{displayName(e.name)}</strong>
					{/if}
					<span class="luv-link-arrow" aria-hidden="true"></span>
					<span class="font-mono text-[0.7rem] text-secondary">{rateOf(e)}</span>
				</div>
				{@render endCard(endOf(e.dst, e.target))}
				{#if consumer || e.note}
					<p class="luv-link-note text-xs text-secondary leading-relaxed">
						{#if consumer}
							供 <a href={`#${consumerUrl || consumer.url}`} class="link text-link">{consumer.host} · {displayName(consumer.task)}</a>。
						{/if}
						{e.note ? displayName(e.note) : ""}
					</p>
				{/if}
			</div>
		{/each}

		{#if result.bulk.length > 0}
			<h3 class="text-sm font-bold pt-3 mt-1 border-t border-dashed border-shadow">常规矿物分流</h3>
			{#each result.bulk as e}
				{@const key = `${e.source}→${e.target}`}
				{@const held = e.target === "异常检查"}
				{@const fluid = e.via === "独立管道"}
				<div class="luv-link-row" data-kind={fluid ? "pipe" : held ? "hold" : "item"}>
					{@render endCard(held ? { title: "统一投料", unit: "投料缓冲箱", device: "", href: "#home" } : endOf(e.source, e.source))}
					<div class="luv-link-carrier">
						<small class="font-mono text-[0.7rem]">{held ? "不入网" : e.target === STOCK_STAGE ? "主网归仓" : e.source === e.target && e.via === "主网分拣" ? "主网分拣 · 回流" : (subnetPath(db, e) ?? e.via)}</small>
						<strong class="font-semibold">{bulkSummary(e)}</strong>
						<span class="luv-link-arrow" aria-hidden="true"></span>
					</div>
					{@render endCard(endOf(e.target, e.target))}
					<details class="luv-link-note text-xs" ontoggle={ev => toggleBulk(key, (ev.currentTarget as HTMLDetailsElement).open)}>
						<summary class="cursor-pointer font-mono text-link">查阅 {e.items.length} 种物料</summary>
						{#if openBulk.includes(key)}
							<div class="mt-2 flex flex-wrap gap-1.5">
								{#each e.items as i}
									<a href={`#ore/${db.routes.items[i].id}`} class="btn-tag text-xs font-mono">{displayName(db.routes.items[i].name)}</a>
								{/each}
							</div>
						{/if}
					</details>
				</div>
			{/each}
		{/if}
	</div>
</div>
