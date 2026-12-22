<script lang="ts">
import { MONO_STAGE, displayName, formatCount, type StageNetwork, type SubnetCellSpec } from "$lib/luv-ae";

interface Props {
	subnet: NonNullable<StageNetwork["itemSubnet"]>;
	stageName?: string;
}

let { subnet, stageName = MONO_STAGE }: Props = $props();

let cells = $derived.by((): SubnetCellSpec[] => {
	if (subnet.cells?.length) return subnet.cells;
	const list: SubnetCellSpec[] = [];
	if (subnet.incoming.length) list.push({ label: "元件 1 · 主网来料", items: subnet.incoming, equalDistribution: subnet.incoming.length > 1 });
	if (subnet.internal.length) list.push({ label: `元件 ${list.length + 1} · 内部周转`, items: subnet.internal, equalDistribution: subnet.internal.length > 1 });
	return list;
});
</script>

<div class="flex flex-col gap-2.5 text-xs leading-relaxed">
	<p>
		<strong>{stageName} · {cells.length} 张分区存储元件</strong><br>
		用<strong>元件工作台</strong>逐张给 <strong>16k-ME存储元件</strong>做精确实物分区，不装矿典过滤卡、模糊卡和反相卡；多物品元件加装<strong>均等分配卡（Equal Distribution Card）</strong>。全部插入同一台子网 <strong>ME驱动器</strong>，严禁留未分区的通用存储元件。
	</p>
	<dl class="border border-shadow bg-background/70 divide-y divide-shadow">
		{#each cells as cell}
			<div class="p-2.5">
				<dt class="font-bold flex flex-wrap items-center gap-1.5">
					<span>{displayName(cell.label)}（{cell.items.length} 种）</span>
					{#if cell.size}
						<span class="px-1.5 py-0.5 font-mono text-[0.68rem] border border-shadow bg-block text-secondary">{cell.size}</span>
					{/if}
					{#if cell.equalDistribution}
						<span class="px-1.5 py-0.5 font-mono text-[0.68rem] border border-accent/40 bg-accent/15 text-accent">均等分配卡（Equal Distribution Card）</span>
					{/if}
				</dt>
				<dd class="mt-1">{cell.items.map(displayName).join("、")}</dd>
				{#if cell.note}
					<dd class="mt-1 text-secondary">{displayName(cell.note)}</dd>
				{/if}
			</div>
		{/each}
	</dl>
	{#if subnet.gate}
		<div class="p-2.5 border border-warning/50 bg-warning/10 flex flex-col gap-1">
			<strong class="text-warning">ME标准发信器门控 · {displayName(subnet.gate.item)} ≥ {formatCount(subnet.gate.threshold)} 份</strong>
			<p class="text-secondary">
				{#if subnet.gate.target || subnet.gate.device}
					达到阈值时暂停 <strong>{displayName(subnet.gate.target ?? subnet.gate.device ?? "")}</strong> 启动下一批（不中断当前批次），防止来料或副产积压顶死子网。
				{/if}
				{subnet.gate.note ? displayName(subnet.gate.note) : ""}
			</p>
		</div>
	{/if}
	<div class="border-l-2 border-accent pl-2.5">
		<strong>回主网只写口 · {subnet.outgoing.length} 种</strong>
		<p>这些物品均不存入上述分区存储元件。在子网侧装 1 只 <strong>ME存储总线</strong>（输入/输出模式设为<strong>只写</strong>，优先级 <strong>+10</strong>），贴在主网空白 <strong>ME接口</strong>上，精确白名单选取下列实物。</p>
		<p class="mt-1 text-secondary">{subnet.outgoing.map(displayName).join("、")}</p>
	</div>
</div>
