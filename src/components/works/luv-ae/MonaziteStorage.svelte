<script lang="ts">
import type { StageNetwork } from "$lib/luv-ae";

let { subnet }: { subnet: NonNullable<StageNetwork["itemSubnet"]> } = $props();
</script>

<div class="flex flex-col gap-2 text-xs leading-relaxed">
	<p><strong>两张元件如何分区</strong><br />用 ME 工作台逐张设置物品存储元件，按下方清单精确选取实物，不装矿典卡、模糊卡和反相卡。把两张元件插入同一台子网 ME 驱动器，子网内不要留未分区的通用盘。</p>
	<dl class="border border-shadow bg-background/70 divide-y divide-shadow">
		<div class="p-2.5">
			<dt class="font-bold">元件 1 · 主网来料（{subnet.incoming.length} 种）</dt>
			<dd class="mt-1">{subnet.incoming.join("、")}</dd>
		</div>
		<div class="p-2.5">
			<dt class="font-bold">元件 2 · 内部周转（{subnet.internal.length} 种）</dt>
			<dd class="mt-1">{subnet.internal.join("、")}</dd>
		</div>
	</dl>
	<p class="text-secondary">来料即使占满元件 1，也不会挤占元件 2 的周转空间。同一张元件里的物品仍共享容量。</p>
	<details class="text-xs leading-relaxed">
		<summary class="text-link cursor-pointer">连续投矿时如何给回流粉留空间</summary>
		<p class="mt-1.5">在同一台驱动器加第 3 张元件，单收粉碎的独居石矿石。把它从元件 1 移除，其余四种仍放在元件 1。元件 2 不变。</p>
		<p class="mt-1.5">用子网 ME 电平发信器监测硫酸独居石粉。模拟中用 128 份作为暂停线，达到后只禁止溶解罐启动下一批。库存回落后仍须按 10∶1 配液。发信器另占 1 频道，实机可按仓容调整。</p>
	</details>
	<div class="border-l-2 border-accent pl-2.5">
		<strong>回主网仅写口 · {subnet.outgoing.length} 种</strong>
		<p>这些物品不存入上述两张元件。把子网的 ME 存储总线贴在主网空白 ME 接口上，设为仅写，精确选择下列实物。</p>
		<p class="mt-1 text-secondary">{subnet.outgoing.join("、")}</p>
	</div>
</div>
