<script lang="ts">
import ReactorWiring from "./ReactorWiring.svelte";
import SetupBadge from "./SetupBadge.svelte";
import MonaziteStorage from "./MonaziteStorage.svelte";
import type { GraphPick } from "./BlueprintGraph.svelte";
import { EXTERNAL_NAME, STOCK_STAGE, endpointUrl, formatChance, formatQty, subnetPath, type RareEarthIO, type RecipeSetup, type TopologyData, type TransportEdge } from "$lib/luv-ae";
import { graphEdgesWithLoops, WIRE_KINDS, type GraphModel } from "$lib/luv-ae-graph";

interface Props {
	db: TopologyData;
	model: GraphModel;
	pick: NonNullable<GraphPick>;
	onpick: (pick: GraphPick) => void;
	/** Route of a deep link; the duty it names opens first on a multi-recipe machine. */
	focusUrl?: string;
}

let { db, model, pick, onpick, focusUrl = "" }: Props = $props();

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
	item: "跨环节物品由主网仅写存储总线送到对应子网的 ME 接口，去向由矿典卡决定。环节内可用子网或物品导管。",
	draw: "库存通过单独的只读存储总线向主网开放。机器用存储输入总线（ME，GT 2718）精确选料，按配方取用。",
	feed: "固体原料只补库存缺口，经主网分拣写入成品子网。各工序按需取用。"
};

let node = $derived("node" in pick ? pick.node : undefined);
let edge = $derived("edge" in pick ? pick.edge : undefined);
const GENERAL = "general";
/** Everything one physical machine does: its ordinary stage duty plus each recipe routed to it. */
let duties = $derived.by(() => {
	if (!node) return [];
	const list = (node.refs ?? []).map(ref => ({ key: ref, label: steps.get(ref)?.task ?? ref }));
	return node.general ? [{ key: GENERAL, label: "常规工序" }, ...list] : list;
});
let chosen = $state<{ node: string; key: string }>();
let dutyKey = $derived.by(() => {
	if (node && chosen?.node === node.id && duties.some(d => d.key === chosen?.key)) return chosen.key;
	return duties.find(d => tr.nodes[d.key]?.url === focusUrl)?.key ?? duties[0]?.key ?? "";
});
let record = $derived(tr.nodes[dutyKey]);
let step = $derived(steps.get(dutyKey));
// The drawing shows a machine's permanent pipes. Each recipe consumes only its own inlet set.
let fluidDuties = $derived.by(() => duties.flatMap(({ key, label }) => {
	const recipe = steps.get(key);
	if (!recipe) return [];
	const flows = (materials: RareEarthIO[]) => materials.filter(m => m.fluid).map(m => `${m.name} ${formatQty(true, m.qty)}`).join("、");
	const inlet = flows(recipe.inputs);
	const outlet = flows(recipe.outputs);
	return inlet || outlet ? [{ key, label, inlet, outlet }] : [];
}));
let busInputs = $derived(record ? allEdges.filter(e => e.bus === 2718 && tr.nodes[e.dst]?.device === record.device) : []);
let subnet = $derived(db.stages[model.nodes.find(n => n.id === "subnet")?.stage ?? ""]?.network.itemSubnet);
let localInput = $derived(model.edges.find(e => e.kind === "subnet" && e.dst === node?.id));
let members = $derived(node?.general ? db.stages[node.id.split("-")[0]]?.network.parallel : undefined);
let hostStage = $derived(node && dutyKey === GENERAL ? node.id.split("-")[0] : "");
let reactor = $derived(db.stages.独居石处理.network.reactors?.find(plan => plan.device === node?.id));
let returnPipes = $derived(node?.loops?.length ? graphEdgesWithLoops(model).map((e, index) => ({ e, index })).filter(({ e }) => e.src === node.id && e.dst === node.id) : []);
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
			return { text: peerLabel(e.src, e.target), href: url ? `#${url}` : "", via: subnetPath(db, e) ?? e.via };
		});
	for (const e of tr.bulk) {
		if (e.target !== tr.nodes[ref]?.host || !e.items.some(i => db.routes.items[i].id === m.id)) continue;
		const url = endpointUrl(db, e.source);
		list.push({ text: e.source, href: url ? `#${url}` : "", via: subnetPath(db, e) ?? e.via });
	}
	return list;
}

function routeName(e: TransportEdge): string {
	const path = subnetPath(db, e);
	if (path) return path;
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
			<span class="bp-key" data-kind={edge.kind}><span class="bp-key-line" aria-hidden="true"></span>{edge.src === edge.dst ? "同机回流" : kindLabel(edge.kind)}</span>
		{:else if node && duties.length}
			<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">{members?.length ? "并行设备" : "物理设备"} · {duties.length} 道工序</span>
		{:else}
			<span class="px-2 py-0.5 border border-shadow bg-background text-secondary">连接端点</span>
		{/if}
		<button type="button" class="btn-tag text-xs" onclick={() => onpick(null)}>返回环节详情</button>
	</div>

	{#if edge}
		<h3 class="text-lg font-bold leading-snug">{edge.label || "ME 接口直送"}</h3>
		<div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
			<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.src) ?? model.nodes[0] })}>{titleOf(edge.src)}</button>
			{#if edge.src === edge.dst}
				<span class="text-secondary">输出仓 ↻ 同机输入仓</span>
			{:else}
				<span class="text-secondary" aria-hidden="true">{edge.both ? "⇄" : "→"}</span>
				<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.dst) ?? model.nodes[0] })}>{titleOf(edge.dst)}</button>
			{/if}
		</div>
		<p class="text-xs text-primary leading-relaxed whitespace-pre-line wrap-anywhere max-h-72 overflow-y-auto pr-1">{edge.detail}</p>
		{#if edge.kind === "subnet" && subnet}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">
				{#if edge.src === "subnet"}
					{edge.dst === subnet.standalone ? "用子网 ME 输出总线送入单方块。" : "用子网存储输入总线（GT 2718）精确选取上列物品。"} 数量为配方单批用量。
				{:else}
					{edge.src === subnet.standalone ? "用子网 ME 输入总线从机器输出侧抽取。" : "本机所有固体从同一只 GT 2710 返回子网，无需分输出槽。"}
				{/if}
			</p>
		{:else if edge.src === "subnet" && subnet}
			<p class="text-xs text-secondary leading-relaxed">子网的仅写 ME 存储总线贴主网空白 ME 接口，只选这 {subnet.outgoing.length} 种实物。两张缓存元件都排除它们。主网拒收时，物品留在源端等待。</p>
		{:else if edge.src === "interface" && edge.dst === "subnet" && subnet}
			<p class="text-xs text-secondary leading-relaxed">主网仅写存储总线沿用原矿典卡，贴子网空白 ME 接口。接口配置槽留空，来料存入子网 ME 驱动器的 1 号元件，供机器按需取用。</p>
		{:else if edge.src === "interface" && edge.kind === "item"}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">
				{edge.label ? "此接口有多个去向，按标注的物品分流。" : "接口只供这一个去向，直接送入即可，无需再加物品过滤。"}
			</p>
		{:else if KIND_NOTES[edge.kind]}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{KIND_NOTES[edge.kind]}</p>
		{/if}
	{:else if node}
		<h3 class="text-lg font-bold leading-snug wrap-anywhere">{node.title}</h3>
		{#if members && members.length}
			<p class="text-xs text-secondary leading-relaxed">同配置并行 {members.length} 台 · {members.join("、")} 号。每批用量按单台计算。</p>
		{/if}
		{#if duties.length > 1}
			<div class="flex flex-col gap-1.5">
				<h4 class="text-xs font-mono font-bold text-secondary">本机承载的工序</h4>
				<div class="flex flex-wrap gap-1.5">
					{#each duties as duty (duty.key)}
						<button type="button" class="btn-tag text-xs font-mono" class:btn-tag-active={duty.key === dutyKey} aria-pressed={duty.key === dutyKey} onclick={() => (chosen = { node: node.id, key: duty.key })}>{duty.label}</button>
					{/each}
				</div>
			</div>
		{/if}
		{#if returnPipes.length}
			<div class="flex flex-wrap items-center gap-1.5 text-xs">
				<strong>同机回流</strong>
				{#each returnPipes as { e, index }}
					<button type="button" class="btn-tag text-xs" onclick={() => onpick({ edge: e, index })}>↻ {e.label}</button>
				{/each}
			</div>
		{/if}
		{#if reactor}
			<ReactorWiring plan={reactor} steps={db.mono.steps} selected={record?.line} />
		{/if}
		{#if fluidDuties.length > 1}
			<div class="p-2.5 border border-shadow bg-background/70 text-xs leading-relaxed flex flex-col gap-2" data-kind="pipe">
				<h4 class="font-bold">整机接管 · 按工序分批</h4>
				<p class="text-secondary">同种进料可共用输入仓，不同流体分仓。点选工序查看这一批的完整配方。</p>
				{#each fluidDuties as d (d.key)}
					<button type="button" class="text-left border-l-2 pl-2 hover:text-accent" style:border-color={d.key === dutyKey ? "var(--wire)" : "transparent"} aria-pressed={d.key === dutyKey} onclick={() => (chosen = { node: node.id, key: d.key })}>
						<strong class="block" class:text-accent={d.key === dutyKey}>{d.label}</strong>
						{#if d.inlet}<span class="block">进　{d.inlet}</span>{/if}
						{#if d.outlet}<span class="block">出　{d.outlet}</span>{/if}
					</button>
				{/each}
				{#if duties.some(d => d.key === "mono:39885")}
					<p>水、浓缩氮化独居石稀土溶液、丙酮各接一个输入仓。两个出液仓分别锁定产物。丙酮只供饱和工序，关闭物品输入分离，电路留空。</p>
				{/if}
			</div>
		{/if}
		{#if hostStage && db.stages[hostStage]}
			{@const info = db.stages[hostStage]}
			<p class="text-xs font-mono text-accent">常规工序 · {info.hint}</p>
			<SetupBadge setup={info.setup} detailed={true} />
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{info.note}</p>
			<a href={`#cards/${hostStage}`} class="btn-outline justify-center text-xs">查看 {hostStage} 矿典卡 →</a>
		{:else if record && step}
			<p class="text-xs font-mono text-accent">{record.stage === record.host ? "本环节工序" : `${record.stage} 专线 · 借用本机`} · {step.task}</p>
			<SetupBadge setup={step.setup} detailed={true} />
			<p class="text-xs font-mono text-secondary">{record.device}</p>
			{#if subnet}
				<div class="p-2.5 border-l-2 bg-background/70 text-xs leading-relaxed" data-kind="subnet" style="border-color: var(--wire)">
					{#if node.id === subnet.standalone}
						<p>子网 ME 输出总线只送{localInput?.label}。从另一面的输出槽用 ME 输入总线抽回全部产物。</p>
					{:else}
						{#if localInput && !reactor}<p>子网 2718 选料 · {localInput.label}</p>{/if}
						<p>全部固体用一只 GT 2710 回子网。关闭 Cache Mode，开启防溢出。总线仍有待发缓存。</p>
						{#if busInputs.length && localInput && !reactor}
							<p>主网和子网各用一只输入总线。两只不染色，关闭输入分离，两边选料不要重复。</p>
						{/if}
					{/if}
				</div>
			{/if}
			{#if busInputs.length && !reactor}
				<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs leading-relaxed">本机接一只主网存储输入总线（ME，GT 2718），精确选择 {busInputs.map(e => e.name).join("、")}。用量按下方配方。</p>
			{/if}
			{#if record.host === "电解" && record.deviceNo === 2}
				<p class="text-xs text-warning leading-relaxed">固体只用一个 ME 输出总线回主网。无需输出过滤，流体分仓接管。</p>
			{/if}

			<h4 class="text-xs font-mono font-bold text-secondary">{duties.length > 1 ? step.task + " · " : ""}每批入料</h4>
			<ul class="flex flex-col gap-1.5 text-xs">
				{#each step.inputs as m}
					{@const senders = sendersOf(dutyKey, m)}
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
				{#each outputsOf(dutyKey) as group}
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
		{:else if node.id === "subnet" && subnet}
			<div class="flex flex-col gap-3 text-xs leading-relaxed">
				<div class="border-l-2 bg-background p-2.5" data-kind="subnet" style="border-color: var(--wire)">
					<strong>缓存放在独居石子网的 1 台 ME 驱动器里</strong>
					<p>把驱动器接到子网任一有空余频道的支线，和机器共用这个子网。进料接口的配置槽留空，驱动器不用串在接口与机器之间。</p>
					<p class="mt-1 text-secondary">子网 {subnet.channels} 频道 · 主网 {subnet.mainChannels} 频道。驱动器的 1 个频道已计入子网，两张元件不另占频道。子网用独立控制器和致密主干，两网线缆隔离。</p>
				</div>
				<div>
					<strong>进料与取料</strong>
					<p>主网仅写存储总线沿用原矿典卡，贴子网空白 ME 接口。来料进入元件 1。多方块按需从子网 GT 2718 取料，固体产物经 GT 2710 写回子网。关闭 GT 2710 的本地缓存，保留子网驱动器的共享缓存。电磁离析机用 ME 输出总线送料、ME 输入总线收料。</p>
				</div>
				<MonaziteStorage {subnet} />
				<div>
					<strong>为什么要留周转空间？</strong>
					<p>大化反 2 号每次从元件 1 取 3 份二氧化铈粉。每批产出的 4 份氯化铈粉先存入元件 2。攒够 8 份后，同一台机器取回，配 3,000 L 草酸制成 5 份草酸铈粉，再存入元件 2 等高炉取用。</p>
					<p class="mt-1 text-secondary">氧化铕（III）粉则直接回主网归仓。启用铕精炼时，大化反 2 号从主网另取。</p>
				</div>
				<div>
					<strong>堵料时先看哪一处？</strong>
					<ul class="list-disc pl-4 space-y-1">
						<li>来料进不去，检查元件 1 的剩余容量和进料口。</li>
						<li>中间品出不来，检查元件 2 的余量和下游机器的取料设置。</li>
						<li>外送物堵在机器，检查回送白名单和主网接收端。主网满时物品在源端等，回送口也不会主动搬走盘里的旧库存。</li>
					</ul>
				</div>
				<a href="/works/luv-ae/retrofit.md" download class="btn-outline justify-center">下载施工清单 · 第 5 节 ↓</a>
			</div>
		{:else}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{node.sub}</p>
			{#if node.url}
				<a href={`#${node.url}`} class="btn-solid justify-center text-xs">打开 {node.title} →</a>
			{/if}
		{/if}

		{#if related.length}
			<h4 class="text-xs font-mono font-bold text-secondary">{duties.length > 1 ? "整机连线" : "图中连线"} · {related.length}</h4>
			<div class="flex flex-col gap-1">
				{#each related as { e, index }}
					<button type="button" class="bp-key justify-start text-xs text-left" data-kind={e.kind} onclick={() => onpick({ edge: e, index })}>
						<span class="bp-key-line shrink-0" aria-hidden="true"></span>
						<span class="truncate">{e.src === node.id ? `→ ${titleOf(e.dst)}` : `← ${titleOf(e.src)}`}{e.label ? ` · ${e.label}` : ""}</span>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</div>
