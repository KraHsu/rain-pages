<script lang="ts">
import ReactorWiring from "./ReactorWiring.svelte";
import SetupBadge from "./SetupBadge.svelte";
import MonaziteStorage from "./MonaziteStorage.svelte";
import Scene3D from "./Scene3D.svelte";
import type { GraphPick } from "./BlueprintGraph.svelte";
import { BAST_STAGE, EXTERNAL_NAME, MONO_STAGE, STOCK_STAGE, displayName, endpointUrl, formatChance, formatQty, matchLabel, subnetPath, type RareEarthIO, type RecipeSetup, type TopologyData, type TransportEdge } from "$lib/luv-ae";
import { graphEdgesWithLoops, WIRE_KINDS, type GraphModel } from "$lib/luv-ae-graph";
import { deviceRig, rigScene } from "$lib/luv-ae-scenes";
import { stepOfStage } from "$lib/luv-ae-guide";

interface Props {
	db: TopologyData;
	model: GraphModel;
	pick: NonNullable<GraphPick>;
	onpick: (pick: GraphPick) => void;
	/** Route of a deep link; the duty it names opens first on a multi-recipe machine. */
	focusUrl?: string;
	/** Direct transport node key (e.g. `mono:51330`) from `#unit/<host>/工序/<ref>`. */
	focusRef?: string;
}

let { db, model, pick, onpick, focusUrl = "", focusRef = "" }: Props = $props();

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
const titleOf = (id: string) => displayName(model.nodes.find(n => n.id === id)?.title ?? id);
const KIND_NOTES: Record<string, string> = {
	pipe: "两端通过流体仓与独立管道连接，各种流体分仓锁定；回流管加单向泵控或单向管道。",
	item: "跨环节物品由主网只写 ME存储总线送到对应子网的 ME接口，去向由矿典过滤卡决定。环节内可用子网或物品导管。",
	draw: "库存通过单独的只读 ME存储总线向主网开放。机器用存储输入总线（ME）（GT 2718）精确选料，按配方取用。",
	feed: "固体原料只补库存缺口，经主网分拣写入成品子网。各工序按需取用。"
};

let node = $derived("node" in pick ? pick.node : undefined);
let edge = $derived("edge" in pick ? pick.edge : undefined);
const GENERAL = "general";
/** Everything one physical machine does: its ordinary stage duty plus each recipe routed to it. */
let duties = $derived.by(() => {
	if (!node) return [];
	const list = (node.refs ?? []).map(ref => ({ key: ref, label: displayName(steps.get(ref)?.task ?? ref) }));
	return node.general ? [{ key: GENERAL, label: "常规工序" }, ...list] : list;
});
let chosen = $state<{ node: string; key: string }>();
let dutyKey = $derived.by(() => {
	if (node && chosen?.node === node.id && duties.some(d => d.key === chosen?.key)) return chosen.key;
	return duties.find(d => (focusRef && d.key === focusRef) || (focusUrl && tr.nodes[d.key]?.url === focusUrl))?.key ?? duties[0]?.key ?? "";
});
let record = $derived(tr.nodes[dutyKey]);
let step = $derived(steps.get(dutyKey));
// The drawing shows a machine's permanent pipes. Each recipe consumes only its own inlet set.
let fluidDuties = $derived.by(() =>
	duties.flatMap(({ key, label }) => {
		const recipe = steps.get(key);
		if (!recipe) return [];
		const flows = (materials: RareEarthIO[]) =>
			materials
				.filter(m => m.fluid)
				.map(m => `${displayName(m.name)} ${formatQty(true, m.qty)}`)
				.join("、");
		const inlet = flows(recipe.inputs);
		const outlet = flows(recipe.outputs);
		return inlet || outlet ? [{ key, label, inlet, outlet }] : [];
	})
);
let busInputs = $derived(record ? allEdges.filter(e => e.bus === 2718 && tr.nodes[e.dst]?.device === record.device) : []);
let subnetStage = $derived(model.nodes.find(n => n.id === "subnet")?.stage ?? "");
let subnet = $derived(db.stages[subnetStage]?.network.itemSubnet);
let subnetCellCount = $derived(subnet?.cells?.length || (subnet?.incoming.length ? 1 : 0) + (subnet?.internal.length ? 1 : 0));
let localInput = $derived(model.edges.find(e => e.kind === "subnet" && e.dst === node?.id));
let localOutput = $derived(model.edges.find(e => e.kind === "subnet" && e.src === node?.id));
let members = $derived(node?.general ? db.stages[node.id.split("-")[0]]?.network.parallel : undefined);
/** The machine as built in game, with the hatches this stage needs. */
let rig = $derived(node?.role === "machine" ? deviceRig(db, model, node) : undefined);
let rigView = $derived(rig && rigScene(rig));
let rigStep = $derived(rig && stepOfStage(rig.device.split("-")[0]));
let hostStage = $derived(node && dutyKey === GENERAL ? node.id.split("-")[0] : "");
let reactorEntry = $derived.by(() => {
	if (!node) return undefined;
	for (const [stage, info] of Object.entries(db.stages)) {
		const plan = info.network.reactors?.find(p => p.device === node.id);
		if (plan) {
			const stageSteps = stage === MONO_STAGE ? db.mono.steps : stage === BAST_STAGE ? db.bast.steps : [];
			return { plan, steps: stageSteps };
		}
	}
	return undefined;
});
let interfaceStage = $derived(node?.id === "interface" ? (node.stage ?? "") : "");
let interfaceInfo = $derived(interfaceStage ? db.stages[interfaceStage] : undefined);
let splitWires = $derived(node?.id === "interface" ? model.edges.map((e, index) => ({ e, index })).filter(({ e }) => e.src === "interface" && e.kind === "item") : []);
let returnPipes = $derived(
	node?.loops?.length
		? graphEdgesWithLoops(model)
				.map((e, index) => ({ e, index }))
				.filter(({ e }) => e.src === node.id && e.dst === node.id)
		: []
);
let related = $derived(node ? model.edges.map((e, index) => ({ e, index })).filter(({ e }) => e.src === node.id || e.dst === node.id) : []);

function peerLabel(key: string, otherStage: string): string {
	const peer = tr.nodes[key];
	return peer ? `${peer.host !== otherStage ? `${peer.host} · ` : ""}${displayName(peer.task)}` : displayName(key);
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
		if ((e.target !== tr.nodes[ref]?.host && e.target !== tr.nodes[ref]?.stage) || !e.items.some(i => db.routes.items[i].id === m.id)) continue;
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
		{:else if node?.id === "interface" && interfaceInfo}
			<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">ME接口 · {matchLabel(interfaceInfo)}</span>
		{:else if node?.id === "subnet"}
			<span class="px-2 py-0.5 border border-accent/40 bg-accent/15 text-accent">AE 物品子网</span>
		{:else}
			<span class="px-2 py-0.5 border border-shadow bg-background text-secondary">连接端点</span>
		{/if}
		<button type="button" class="btn-tag text-xs" onclick={() => onpick(null)}>返回环节详情</button>
	</div>

	{#if edge}
		<h3 class="text-lg font-bold leading-snug">{displayName(edge.label) || "ME接口直送"}</h3>
		<div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
			<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.src) ?? model.nodes[0] })}>{titleOf(edge.src)}</button>
			{#if edge.src === edge.dst}
				<span class="text-secondary">输出仓 ↻ 同机输入仓</span>
			{:else}
				<span class="text-secondary" aria-hidden="true">{edge.both ? "⇄" : "→"}</span>
				<button type="button" class="btn-tag text-xs" onclick={() => onpick({ node: model.nodes.find(n => n.id === edge.dst) ?? model.nodes[0] })}>{titleOf(edge.dst)}</button>
			{/if}
		</div>
		<p class="text-xs text-primary leading-relaxed whitespace-pre-line wrap-anywhere max-h-72 overflow-y-auto pr-1">{displayName(edge.detail)}</p>
		{#if edge.kind === "subnet" && subnet}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">
				{#if edge.src === "subnet"}
					{subnet.standalone && edge.dst === subnet.standalone ? "用子网 ME输出总线送入单方块。" : "用子网存储输入总线（ME）（GT 2718）精确选取上列物品。"} 数量为配方单批用量。
				{:else}
					{edge.src.includes("化学脱水机")
						? "单方块化学脱水机 III（LuV GT 815，0 频道）自动弹出，经物品导管直入子网空白 ME接口。"
						: subnet.standalone && edge.src === subnet.standalone
							? "用子网 ME输入总线从机器输出侧抽取。"
							: "本机全部固体经 1 只输出总线（ME）（GT 2710）返回子网（关闭缓存模式（Cache Mode）、Shift + 螺丝刀开启检查模式（Check Mode），控制器开启虚空保护（防溢出）），无需分输出槽。"}
				{/if}
			</p>
		{:else if edge.src === "subnet" && subnet}
			<p class="text-xs text-secondary leading-relaxed">子网的只写 ME存储总线（优先级 +10）贴主网空白 ME接口，精确白名单只选这 {subnet.outgoing.length} 种实物。{subnetCellCount} 张分区存储元件均排除它们。主网拒收时，物品留在源端等待。</p>
		{:else if edge.src === "interface" && edge.dst === "subnet" && subnet}
			<p class="text-xs text-secondary leading-relaxed">主网只写 ME存储总线沿用原矿典过滤卡，贴子网空白 ME接口。接口配置槽留空，来料存入子网 ME驱动器的来料分区元件，供机器按需取用。</p>
		{:else if edge.src === "interface" && edge.kind === "item"}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">
				{edge.label ? "此 ME接口有多个去向，按箭头标注的物品分流。" : "此 ME接口只供这一个去向，直接送入即可，无需再加物品过滤。"}
			</p>
		{:else if KIND_NOTES[edge.kind]}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{KIND_NOTES[edge.kind]}</p>
		{/if}
	{:else if node}
		<h3 class="text-lg font-bold leading-snug wrap-anywhere">{displayName(node.title)}</h3>
		{#if members?.length}
			<p class="text-xs text-secondary leading-relaxed">同配置并行 {members.length} 台 · {members.join("、")} 号。每批用量按单台计算。</p>
		{/if}
		{#if rig && rigView}
			<Scene3D scene={rigView} label={displayName(rig.device)} compact />
			{#if rigStep}
				<a href={`#guide/${rigStep.id}/${rig.device}`} class="btn-outline justify-center text-xs">在搭建教程中放大查看</a>
			{/if}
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
					<button type="button" class="btn-tag text-xs" onclick={() => onpick({ edge: e, index })}>↻ {displayName(e.label)}</button>
				{/each}
			</div>
		{/if}
		{#if reactorEntry}
			<ReactorWiring plan={reactorEntry.plan} steps={reactorEntry.steps} selected={record?.line} />
		{/if}
		{#if fluidDuties.length > 1}
			<div class="p-2.5 border border-shadow bg-background/70 text-xs leading-relaxed flex flex-col gap-2" data-kind="pipe">
				<h4 class="font-bold">整机接管 · 按工序分批</h4>
				<p class="text-secondary">同种进料可共用输入仓，不同流体分仓锁定。点选工序查看这一批的完整配方。</p>
				{#each fluidDuties as d (d.key)}
					<button type="button" class="text-left border-l-2 pl-2 hover:text-accent" style:border-color={d.key === dutyKey ? "var(--wire)" : "transparent"} aria-pressed={d.key === dutyKey} onclick={() => (chosen = { node: node.id, key: d.key })}>
						<strong class="block" class:text-accent={d.key === dutyKey}>{d.label}</strong>
						{#if d.inlet}
							<span class="block">进　{d.inlet}</span>
						{/if}
						{#if d.outlet}
							<span class="block">出　{d.outlet}</span>
						{/if}
					</button>
				{/each}
				{#if duties.some(d => d.key === "mono:39885")}
					<p>水、浓缩氮化独居石稀土溶液、丙酮各接 1 只输入仓。2 只输出仓分别锁定产物。丙酮只供饱和工序，关闭输入分离，编程电路留空。</p>
				{/if}
			</div>
		{/if}
		{#if hostStage && db.stages[hostStage]}
			{@const info = db.stages[hostStage]}
			<p class="text-xs font-mono text-accent">常规工序 · {displayName(info.hint)}</p>
			<SetupBadge setup={info.setup} detailed={true} />
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{displayName(info.note)}</p>
			<a href={`#cards/${hostStage}`} class="btn-outline justify-center text-xs">查看 {hostStage} 矿典过滤卡 →</a>
		{:else if record && step}
			<p class="text-xs font-mono text-accent">{record.stage === record.host ? "本环节工序" : `${record.stage} 专线 · 借用本机`} · {displayName(step.task)}</p>
			<SetupBadge setup={step.setup} detailed={true} />
			<p class="text-xs font-mono text-secondary">{record.device}</p>
			{#if subnet && (localInput || localOutput || (subnet.standalone && node.id === subnet.standalone) || record.stage !== record.host)}
				<div class="p-2.5 border-l-2 bg-background/70 text-xs leading-relaxed" data-kind="subnet" style="border-color: var(--wire);">
					{#if record.stage !== record.host}
						<p>跨线借用本机：由 {record.stage} 子网跨挂 1 只存储输入总线（ME）（GT 2718）选料，固体副产共用本机 {record.host} 子网输出总线（ME）（GT 2710）回送主网。</p>
					{:else if subnet.standalone && node.id === subnet.standalone}
						<p>子网 ME输出总线只送 {displayName(localInput?.label ?? "")}。从另一面的输出槽用 ME输入总线抽回全部产物。</p>
					{:else if record.machine === "化学脱水机 III"}
						<p>单方块化学脱水机 III（LuV GT 815，0 频道）：水合硝酸铵浆液经流体管道直入；硝酸铵粉自动弹出，经物品导管直入子网空白 ME接口，副产水直排流体回收。</p>
					{:else}
						{#if localInput && !reactorEntry}
							<p>子网存储输入总线（ME）（GT 2718）选料 · {displayName(localInput.label)}</p>
						{/if}
						{#if localOutput}
							<p>全部固体用 1 只输出总线（ME）（GT 2710）回子网：关闭缓存模式（Cache Mode）、Shift + 螺丝刀开启检查模式（Check Mode），控制器开启虚空保护（防溢出）。</p>
						{/if}
						{#if busInputs.length && localInput && !reactorEntry}
							<p>
								{#if record.machine === "大型化学反应釜"}
									主网与子网各用 1 只存储输入总线（ME）（GT 2718），大化反无输入分离开关，保持两只总线同为 Fluix默认色不染色即默认合料，两边选料不要重复。
								{:else}
									主网与子网各用 1 只存储输入总线（ME）（GT 2718），保持 Fluix默认色不染色，关闭输入分离，两边选料不要重复。
								{/if}
							</p>
						{/if}
					{/if}
				</div>
			{/if}
			{#if busInputs.length && !reactorEntry}
				<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs leading-relaxed">本机接 1 只主网存储输入总线（ME）（GT 2718），精确选择 {busInputs.map(e => displayName(e.name)).join("、")}。用量按下方配方。</p>
			{/if}
			{#if record.host === "电解" && record.deviceNo === 2}
				<p class="text-xs text-warning leading-relaxed">固体只用 1 只输出总线（ME）（GT 2710）回主网，不设过滤，关闭缓存模式（Cache Mode）、Shift + 螺丝刀开启检查模式（Check Mode），控制器开启虚空保护（防溢出）；流体分仓锁定接管。</p>
			{/if}

			<h4 class="text-xs font-mono font-bold text-secondary">{duties.length > 1 ? `${displayName(step.task)} · ` : ""}每批入料</h4>
			<ul class="flex flex-col gap-1.5 text-xs">
				{#each step.inputs as m}
					{@const senders = sendersOf(dutyKey, m)}
					<li class="p-2 border border-shadow bg-background flex flex-col gap-0.5" data-kind={m.fluid ? "pipe" : "item"} style="border-left: 3px solid var(--wire);">
						<strong class="font-semibold">{displayName(m.name)} {formatQty(m.fluid, m.qty)}</strong>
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
						<strong class="font-semibold">{displayName(first.name)} {formatQty(first.fluid, first.qty)}{formatChance(first.chance)}</strong>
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
				<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{displayName(step.note)}</p>
			{/if}
			<a href={`#${record.url}`} class="btn-outline justify-center text-xs">沿 {record.stage} 分步查看 →</a>
		{:else if node.id === "interface" && interfaceInfo}
			<div class="flex flex-col gap-2.5 text-xs leading-relaxed">
				<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-2.5 border border-shadow bg-background">
					<dt class="font-mono text-secondary">入口</dt>
					<dd>{displayName(interfaceInfo.network.port)}</dd>
					<dt class="font-mono text-secondary">子网</dt>
					<dd>{displayName(interfaceInfo.network.subnet)}</dd>
					<dt class="font-mono text-secondary">规则</dt>
					<dd>{displayName(interfaceInfo.method)}</dd>
				</dl>
				{#if splitWires.length > 1}
					<div class="flex flex-col gap-1.5">
						<h4 class="font-mono font-bold text-secondary">接口分流明细 · {splitWires.length} 个去向</h4>
						<p class="text-secondary">此 ME接口面向多个下游，按箭头标注的过滤条件送往对应设备。</p>
						{#each splitWires as { e, index }}
							<button type="button" class="p-2 border border-shadow bg-background/80 hover:border-primary text-left flex flex-col gap-0.5 transition-colors" data-kind={e.kind} style="border-left: 3px solid var(--wire);" onclick={() => onpick({ edge: e, index })}>
								<strong class="font-semibold text-primary">→ {titleOf(e.dst)}{e.label ? ` · ${displayName(e.label)}` : ""}</strong>
								{#if e.detail}
									<span class="text-secondary line-clamp-2">{displayName(e.detail)}</span>
								{/if}
							</button>
						{/each}
					</div>
				{:else if splitWires.length === 1}
					{@const only = splitWires[0]}
					<p class="p-2.5 border-l-2 border-accent bg-background/70 text-secondary">此 ME接口仅供给 <strong>{titleOf(only.e.dst)}</strong> 一个去向，直接送入即可，无需二次物品过滤。</p>
				{/if}
				{#if interfaceInfo.network.split}
					<dl class="border border-shadow bg-background/70 divide-y divide-shadow">
						{#each Object.entries(interfaceInfo.network.split) as [branch, items]}
							<div class="p-2">
								<dt class="font-bold text-primary">{displayName(branch)}</dt>
								<dd class="mt-0.5 text-secondary">{items.map(displayName).join("、")}</dd>
							</div>
						{/each}
					</dl>
				{/if}
				{#if interfaceInfo.samples.length > 0}
					<div class="p-2.5 border border-shadow bg-background/70 flex flex-col gap-1.5">
						<strong class="text-primary">{interfaceInfo.rule ? "附加实物白名单 · 第 2 只主网只写 ME存储总线" : "实物白名单"}</strong>
						{#if interfaceInfo.rule}
							<p class="text-secondary">以下 {interfaceInfo.samples.length} 件物品没有矿典标签，在同一写入口 ME接口旁加挂第 2 只主网只写 ME存储总线（优先级 0）直接收仓。</p>
						{/if}
						<div class="flex flex-wrap gap-1.5">
							{#each interfaceInfo.samples as s}
								<span class="px-2 py-0.5 font-mono border border-shadow bg-block">{displayName(s)}</span>
							{/each}
						</div>
					</div>
				{/if}
				<a href={`#cards/${interfaceStage}`} class="btn-outline justify-center text-xs">查看 {interfaceStage} 矿典过滤卡 →</a>
			</div>
		{:else if node.id === "subnet" && subnet}
			<div class="flex flex-col gap-3 text-xs leading-relaxed">
				<div class="border-l-2 bg-background p-2.5" data-kind="subnet" style="border-color: var(--wire);">
					<strong>缓存放在{subnetStage}子网的 1 台 ME驱动器里</strong>
					<p>把 ME驱动器接到子网任一有空余频道的支线，和机器共用这个独立子网。进料空白 ME接口的配置槽留空，两网仅用石英纤维传电、严禁互通频道。</p>
					<p class="mt-1 text-secondary">
						子网 {subnet.channels} 频道{subnet.terminalChannels ? `（含终端 ${subnet.terminalChannels}）` : ""} · 主网 {subnet.mainChannels} 频道。ME驱动器的 1 个频道已计入子网，{subnetCellCount} 张分区存储元件不另占频道。{subnet.controller ? `${subnet.controller}。` : "子网与主网线缆隔离。"}
					</p>
				</div>
				<div>
					<strong>进料与取料</strong>
					<p>
						主网只写 ME存储总线沿用原矿典过滤卡，贴子网空白 ME接口，来料存入来料分区元件。多方块按需经子网存储输入总线（ME）（GT 2718）取料，固体产物统一经输出总线（ME）（GT 2710）写回子网（关闭缓存模式（Cache Mode）、Shift + 螺丝刀开启检查模式（Check Mode），控制器开启虚空保护（防溢出））。{subnet.standalone
							? "单方块用 ME输出总线送料、ME输入总线收料。"
							: ""}
					</p>
				</div>
				<MonaziteStorage {subnet} stageName={subnetStage} />
				{#if subnetStage === MONO_STAGE}
					<div>
						<strong>为什么要留周转空间？</strong>
						<p>大型化学反应釜 2 号每次从元件 2（主网回流粉，含氟碳线并入的二氧化铈粉）取 3 份二氧化铈粉。每批产出的 4 份氯化铈粉先存入元件 3（内部周转粉），攒够 8 份后同一台机器取回，配 3,000 L 草酸制成 5 份草酸铈粉再回存元件 3 等工业高炉 1 号（配主网碳粉）取用。</p>
						<p class="mt-1 text-secondary">氧化铕（III）粉直回主网归仓；启用铕精炼时，大型化学反应釜 2 号再从主网另取。</p>
					</div>
				{:else if subnetStage === BAST_STAGE}
					<div>
						<strong>氟碳镧铈子网关键防堵要点</strong>
						<p>工业高炉 2 号（子网氟化钐精粉 + 主网钙粉）须关闭输入分离且不放电路（防钙炼锭）；工业搅拌机 1 号须开启输入分离（离线 GT 70 虚拟 06 号 + 子网 GT 2718 虚拟 07 号）。</p>
						<p class="mt-1">大型化学反应釜 1 号（子网 01 号 + 主网生硅粉/盐）与大型化学反应釜 2 号（子网氮化钐-铽混合物粉等 + 主网铜粉）无输入分离开关，保持主网与子网两只 GT 2718 同为 Fluix默认色且选料不重复。</p>
						<p class="mt-1 text-secondary">硝酸铵粉配 ME标准发信器门控（≥ 256 份暂停化学脱水机 III 1 号或埃克森美孚化工厂 1 号），{subnet.outgoing.length} 种跨线与成品外送物直经只写 ME存储总线（优先级 +10）回送分拣主网。</p>
					</div>
				{/if}
				<div>
					<strong>堵料时先看哪一处？</strong>
					<ul class="list-disc pl-4 space-y-1">
						<li>来料进不去：检查来料分区元件剩余容量、主网只写口与 ME标准发信器门控状态。</li>
						<li>中间品出不来：检查周转元件余量（确认均等分配卡已装）与下游 GT 2718 取料设置。</li>
						<li>外送物堵在机器：检查回主网只写 ME存储总线（优先级 +10）白名单和主网接收端。主网满时物品在源端等待，回送口也不会搬走盘里旧库存。</li>
					</ul>
				</div>
				<a href="/works/luv-ae/retrofit.md" download class="btn-outline justify-center"> 下载施工手册 · {subnetStage === MONO_STAGE ? "第 4 节" : subnetStage === BAST_STAGE ? "第 5 节" : "子网配置"} ↓ </a>
			</div>
		{:else}
			<p class="p-2.5 border-l-2 border-accent bg-background/70 text-xs text-secondary leading-relaxed">{displayName(node.sub)}</p>
			{#if node.url}
				<a href={`#${node.url}`} class="btn-solid justify-center text-xs">打开 {displayName(node.title)} →</a>
			{/if}
		{/if}

		{#if related.length}
			<h4 class="text-xs font-mono font-bold text-secondary">{duties.length > 1 ? "整机连线" : "图中连线"} · {related.length}</h4>
			<div class="flex flex-col gap-1">
				{#each related as { e, index }}
					<button type="button" class="bp-key justify-start text-xs text-left" data-kind={e.kind} onclick={() => onpick({ edge: e, index })}>
						<span class="bp-key-line shrink-0" aria-hidden="true"></span>
						<span class="truncate">{e.src === node.id ? `→ ${titleOf(e.dst)}` : `← ${titleOf(e.src)}`}{e.label ? ` · ${displayName(e.label)}` : ""}</span>
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</div>
