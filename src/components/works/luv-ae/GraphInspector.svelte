<script lang="ts">
import SetupBadge from "./SetupBadge.svelte";
import type { GraphPick } from "./BlueprintGraph.svelte";
import { EXTERNAL_NAME, STOCK_STAGE, endpointUrl, formatChance, formatQty, type RareEarthIO, type RecipeSetup, type TopologyData, type TransportEdge } from "$lib/luv-ae";
import { WIRE_KINDS, type GraphModel } from "$lib/luv-ae-graph";

interface Props {
	db: TopologyData;
	model: GraphModel;
	pick: NonNullable<GraphPick>;
	onpick: (pick: GraphPick) => void;
}

let { db, model, pick, onpick }: Props = $props();

interface Step {
	task: string;
	note?: string;
	inputs: RareEarthIO[];
	outputs: RareEarthIO[];
	setup?: RecipeSetup;
}

let tr = $derived(db.transport);
let steps = $derived(new Map<string, Step>([...db.mono.steps.map(s => [`mono:${s.line}`, s] as const), ...db.bast.steps.map(s => [`bast:${s.line}`, s] as const), ...db.ps.steps.map(s => [`ps:${s.line}`, s] as const), ...db.indium.steps.map(s => [`indium:${s.line}`, s] as const)]));
let allEdges = $derived([...tr.edges, ...tr.pipes, ...tr.feeds]);

const kindLabel = (kind: string) => WIRE_KINDS.find(k => k.key === kind)?.label ?? kind;
const titleOf = (id: string) => model.nodes.find(n => n.id === id)?.title ?? id;
const KIND_NOTES: Record<string, string> = {
	pipe: "两端通过流体仓与独立管道连接，各种流体分仓。",
	item: "跨环节物品由主网仅写存储总线送到对应子网的 ME 接口，去向由矿典卡决定。同环节中间品由本地子网转送。",
	direct: "用定向物品导管连接，限定来源与品种，不进主网。",
	feed: "外部网络定量补入对应工序，不占用主网成品。"
};

let node = $derived("node" in pick ? pick.node : undefined);
let edge = $derived("edge" in pick ? pick.edge : undefined);
let record = $derived(node?.ref ? tr.nodes[node.ref] : undefined);
let step = $derived(node?.ref ? steps.get(node.ref) : undefined);
let related = $derived(node ? model.edges.map((e, index) => ({ e, index })).filter(({ e }) => e.src === node.id || e.dst === node.id) : []);

function peerLabel(key: string, otherStage: string): string {
	const peer = tr.nodes[key];
	return peer ? `${peer.host !== otherStage ? `${peer.host} · ` : ""}${peer.task}` : key;
}

function sendersOf(ref: string, m: RareEarthIO): { text: string; href: string; via: string }[] {
	const list = allEdges
		.filter(e => e.dst === ref && e.id === m.id)
		.map(e => {
			if (e.source === EXTERNAL_NAME) return { text: `外供 · ${e.mode ?? ""}`, href: `#supply/${m.name}`, via: e.via };
			const url = endpointUrl(db, e.src);
			return { text: peerLabel(e.src, e.target), href: url ? `#${url}` : "", via: e.via };
		});
	if (!list.length && m.name.startsWith("粉碎的")) list.push({ text: "初段粉碎", href: "#unit/初段粉碎", via: "主网分拣" });
	return list;
}

function routeName(e: TransportEdge): string {
	if (e.via === "主网分拣") return e.target === STOCK_STAGE ? "主网归仓" : "主网物品";
	if (e.via === "独立管道") return "流体管道";
	return e.via;
}

function outputsOf(ref: string): TransportEdge[][] {
	const groups = new Map<number, TransportEdge[]>();
	for (const e of tr.edges) {
		if (e.src !== ref) continue;
		const roll = e.roll ?? 0;
		groups.set(roll, [...(groups.get(roll) ?? []), e]);
	}
	return Array.from(groups.values());
}
</script>

<div class="flex flex-col gap-3">
	<div class="flex items-center justify-between gap-2 text-xs font-mono">
		{#if edge}
			<span class="bp-key" data-kind={edge.kind}><span class="bp-key-line" aria-hidden="true"></span>{kindLabel(edge.kind)}</span>
		{:else if record && node}
			<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">{record.host === record.stage ? "本环节工序" : `${record.stage} · 借用本机`}</span>
		{:else}
			<span class="px-2 py-0.5 border border-shadow bg-background text-secondary">连接端点</span>
		{/if}
		<button type="button" class="btn-tag text-xs" onclick={() => onpick(null)}>返回环节详情</button>
	</div>

	{#if edge}
		<h3 class="text-lg font-bold leading-snug">{edge.label}</h3>
		<div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
			<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.src) ?? model.nodes[0] })}>{titleOf(edge.src)}</button>
			<span class="text-secondary" aria-hidden="true">{edge.both ? "⇄" : "→"}</span>
			<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.dst) ?? model.nodes[0] })}>{titleOf(edge.dst)}</button>
		</div>
		<p class="text-xs text-primary leading-relaxed whitespace-pre-line wrap-anywhere max-h-72 overflow-y-auto pr-1">{edge.detail}</p>
		{#if KIND_NOTES[edge.kind]}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{KIND_NOTES[edge.kind]}</p>
		{/if}
	{:else if node}
		<h3 class="text-lg font-bold leading-snug">{node.title}</h3>
		{#if record && step && node.ref}
			<SetupBadge setup={step.setup} detailed={true} />
			<p class="text-xs font-mono text-secondary">{record.device}</p>

			<h4 class="text-xs font-mono font-bold text-secondary">每批入料</h4>
			<ul class="flex flex-col gap-1.5 text-xs">
				{#each step.inputs as m}
					{@const senders = sendersOf(node.ref, m)}
					<li class="p-2 border border-shadow bg-background flex flex-col gap-0.5" data-kind={m.fluid ? "pipe" : "item"} style="border-left: 3px solid var(--wire);">
						<strong class="font-semibold">{m.name} {formatQty(m.fluid, m.qty)}</strong>
						{#if senders.length}
							<span class="text-secondary">
								来自
								{#each senders as s, si}
									{#if si > 0}
										或
									{/if}
									{#if s.href}
										<a href={s.href} class="text-link link">{s.text}</a>
									{:else}
										{s.text}
									{/if}
									<span class="font-mono text-[0.7rem]">/ {s.via}</span>
								{/each}
							</span>
						{/if}
					</li>
				{/each}
			</ul>

			<h4 class="text-xs font-mono font-bold text-secondary">每批产出与去向</h4>
			<ul class="flex flex-col gap-1.5 text-xs">
				{#each outputsOf(node.ref) as group}
					{@const first = group[0]}
					<li class="p-2 border border-shadow bg-background flex flex-col gap-0.5" data-kind={first.fluid ? "pipe" : "item"} style="border-left: 3px solid var(--wire);">
						<strong class="font-semibold">{first.name} {formatQty(first.fluid, first.qty)}{formatChance(first.chance)}</strong>
						{#each group as e}
							{@const url = endpointUrl(db, e.dst)}
							<span class="text-secondary">
								<span class="font-mono text-[0.7rem]">{routeName(e)}{e.recover ? " · 余量" : ""}</span>
								→
								{#if url}
									<a href={`#${url}`} class="text-link link">{peerLabel(e.dst, e.source)}</a>
								{:else}
									{peerLabel(e.dst, e.source)}
								{/if}
							</span>
						{/each}
					</li>
				{/each}
			</ul>

			{#if step.note}
				<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{step.note}</p>
			{/if}
			<a href={`#${record.url}`} class="btn-outline justify-center text-xs">沿 {record.stage} 分步查看 →</a>
		{:else}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{node.sub}</p>
			{#if node.url}
				<a href={`#${node.url}`} class="btn-solid justify-center text-xs">打开 {node.title} →</a>
			{/if}
		{/if}

		{#if related.length}
			<h4 class="text-xs font-mono font-bold text-secondary">图中连线 · {related.length}</h4>
			<div class="flex flex-col gap-1">
				{#each related as { e, index }}
					<button type="button" class="bp-key justify-start text-xs text-left" data-kind={e.kind} onclick={() => onpick({ edge: e, index })}>
						<span class="bp-key-line shrink-0" aria-hidden="true"></span>
						<span class="truncate">{e.src === node.id ? `→ ${titleOf(e.dst)}` : `← ${titleOf(e.src)}`} · {e.label}</span>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</div>
