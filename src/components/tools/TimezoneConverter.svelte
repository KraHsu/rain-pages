<script lang="ts">
import { onMount } from "svelte";
import Icon from "$components/Icon.svelte";
import { DEFAULT_ZONE_IDS, formatHourDiff, formatUtcOffset, formatZoneDisplay, getAllTimezones, getDayOffsetLabel, getOffsetMinutes, getTimezoneEntry, getZonedParts, isDstActive, parseInstantInput, zonedWallClockToEpoch, type TimezoneEntry } from "$lib/timezone";

const STORAGE_KEY = "rain-pages:timezone-list";
const ANCHOR_KEY = "rain-pages:timezone-anchor";

let isLive = $state(true);
let use24h = $state(true);
let epochMs = $state(Date.now());
let zoneIds = $state<string[]>([...DEFAULT_ZONE_IDS]);
let anchorId = $state<string>("Asia/Shanghai");

let allZones = $state<TimezoneEntry[]>([]);
let addQuery = $state("");
let parseInput = $state("");
let parseError = $state("");
let toast = $state("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function notify(message: string) {
	toast = message;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => (toast = ""), 1800);
}

function saveZones() {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(zoneIds));
		localStorage.setItem(ANCHOR_KEY, anchorId);
	} catch {
		// Ignore storage quota / private mode failures.
	}
}

onMount(() => {
	allZones = getAllTimezones();

	try {
		const savedZones = localStorage.getItem(STORAGE_KEY);
		if (savedZones) {
			const parsed = JSON.parse(savedZones);
			if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(x => typeof x === "string")) {
				zoneIds = parsed;
			}
		}
		const savedAnchor = localStorage.getItem(ANCHOR_KEY);
		if (savedAnchor && zoneIds.includes(savedAnchor)) {
			anchorId = savedAnchor;
		} else {
			const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
			if (localTz && zoneIds.includes(localTz)) anchorId = localTz;
			else anchorId = zoneIds[0];
		}
	} catch {
		// Fallback to defaults.
	}

	const timer = setInterval(() => {
		if (isLive) epochMs = Date.now();
	}, 1000);

	return () => clearInterval(timer);
});

let anchorParts = $derived(getZonedParts(epochMs, anchorId));
let anchorOffset = $derived(getOffsetMinutes(epochMs, anchorId));
let anchorMinutesOfDay = $derived(anchorParts.hour * 60 + anchorParts.minute);

let dateValue = $derived(anchorParts.dateKey);
let timeValue = $derived(`${String(anchorParts.hour).padStart(2, "0")}:${String(anchorParts.minute).padStart(2, "0")}`);

function applyAnchorWallClock(dateStr: string, timeStr: string) {
	const [y, m, d] = dateStr.split("-").map(Number);
	const [hh, mm] = timeStr.split(":").map(Number);
	if ([y, m, d, hh, mm].some(n => Number.isNaN(n))) return;
	isLive = false;
	epochMs = zonedWallClockToEpoch(y, m, d, hh, mm, 0, anchorId);
}

function onSliderChange(minutes: number) {
	const hh = Math.floor(minutes / 60);
	const mm = minutes % 60;
	isLive = false;
	epochMs = zonedWallClockToEpoch(anchorParts.year, anchorParts.month, anchorParts.day, hh, mm, 0, anchorId);
}

function jumpToHour(hour: number) {
	isLive = false;
	epochMs = zonedWallClockToEpoch(anchorParts.year, anchorParts.month, anchorParts.day, hour, 0, 0, anchorId);
}

function resetToNow() {
	epochMs = Date.now();
	isLive = true;
}

function setAnchor(id: string) {
	anchorId = id;
	saveZones();
}

function addZone(id: string) {
	if (!zoneIds.includes(id)) {
		zoneIds = [...zoneIds, id];
		saveZones();
	}
	addQuery = "";
}

function removeZone(id: string) {
	if (zoneIds.length <= 1) return;
	zoneIds = zoneIds.filter(z => z !== id);
	if (anchorId === id) anchorId = zoneIds[0];
	saveZones();
}

function resetZones() {
	zoneIds = [...DEFAULT_ZONE_IDS];
	anchorId = "Asia/Shanghai";
	saveZones();
	notify("已恢复默认时区列表");
}

function handleParseInstant() {
	parseError = "";
	const ms = parseInstantInput(parseInput);
	if (ms === null) {
		parseError = "无法解析，请输入 Unix 秒/毫秒时间戳或 ISO 日期时间";
		return;
	}
	isLive = false;
	epochMs = ms;
	notify("已同步到指定时刻");
}

async function copyText(text: string, label: string) {
	try {
		await navigator.clipboard.writeText(text);
		notify(`已复制 ${label}`);
	} catch {
		notify("剪贴板写入失败");
	}
}

function getPeriodMeta(hour: number): { label: string; icon: `${string}--${string}`; tone: string } {
	if (hour >= 6 && hour < 9) return { label: "清晨", icon: "lucide--sunrise", tone: "text-warning" };
	if (hour >= 9 && hour < 18) return { label: "白天", icon: "lucide--sun", tone: "text-accent" };
	if (hour >= 18 && hour < 21) return { label: "傍晚", icon: "lucide--sunset", tone: "text-warning" };
	return { label: "夜间", icon: "lucide--moon", tone: "text-info" };
}

let searchResults = $derived.by(() => {
	const q = addQuery.trim().toLowerCase();
	if (!q) return [];
	return allZones
		.filter(z => !zoneIds.includes(z.id))
		.filter(z => {
			const hay = `${z.city} ${z.region} ${z.id} ${z.keywords ?? ""}`.toLowerCase();
			return q.split(/\s+/).every(term => hay.includes(term));
		})
		.slice(0, 12);
});

let zoneCards = $derived(
	zoneIds.map(id => {
		const entry = getTimezoneEntry(id);
		const parts = getZonedParts(epochMs, id);
		const offsetMin = getOffsetMinutes(epochMs, id);
		const diffMin = offsetMin - anchorOffset;
		const dst = isDstActive(epochMs, id);
		const display = formatZoneDisplay(epochMs, id, use24h, isLive);
		const period = getPeriodMeta(parts.hour);
		const dayLabel = getDayOffsetLabel(parts.dateKey, anchorParts.dateKey);
		const isWorkHour = parts.hour >= 9 && parts.hour < 18;
		const percent = ((parts.hour * 60 + parts.minute) / 1440) * 100;

		return {
			id,
			entry,
			parts,
			offsetText: formatUtcOffset(offsetMin),
			diffText: formatHourDiff(diffMin),
			dst,
			display,
			period,
			dayLabel,
			isWorkHour,
			percent,
			copyPayload: `${entry.city} (${id}): ${display.dateText} ${display.timeText} ${formatUtcOffset(offsetMin)}`
		};
	})
);

let unixSeconds = $derived(Math.floor(epochMs / 1000));
let isoString = $derived(new Date(epochMs).toISOString());
</script>

<div class="flex flex-col gap-6">
	<!-- 基准时间控制面板 -->
	<section class="surface-card p-4 sm:p-5 flex flex-col gap-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<button type="button" class={isLive ? "btn-solid" : "btn-outline"} onclick={resetToNow}>
					<Icon name={isLive ? "lucide--radio" : "lucide--play"} size={14} />
					<span>{isLive ? "实时跟随中" : "恢复实时"}</span>
				</button>

				{#if isLive}
					<button type="button" class="btn-outline" onclick={() => (isLive = false)}>
						<Icon name="lucide--pause" size={14} />
						<span>暂停选时</span>
					</button>
				{/if}

				<button type="button" class="btn-outline" onclick={() => (use24h = !use24h)}>
					<Icon name="lucide--clock-3" size={14} />
					<span>{use24h ? "24 小时制" : "12 小时制"}</span>
				</button>
			</div>

			<div class="flex flex-wrap items-center gap-1.5 text-xs font-mono">
				<span class="text-secondary">快捷时刻：</span>
				{#each [9, 14, 20] as h}
					<button type="button" class="btn-tag" onclick={() => jumpToHour(h)}>{String(h).padStart(2, "0")}:00</button>
				{/each}
			</div>
		</div>

		<div class="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1fr] gap-3 items-end">
			<label class="flex flex-col gap-1 text-xs font-mono text-secondary">
				<span>基准时区</span>
				<select value={anchorId} onchange={e => setAnchor((e.currentTarget as HTMLSelectElement).value)} class="w-full border border-shadow bg-background px-2.5 py-2 text-sm text-primary focus:border-primary outline-none">
					{#each zoneIds as id}
						{@const z = getTimezoneEntry(id)}
						<option value={id}>{z.city} ({id})</option>
					{/each}
				</select>
			</label>

			<label class="flex flex-col gap-1 text-xs font-mono text-secondary">
				<span>基准日期</span>
				<input type="date" value={dateValue} onchange={e => applyAnchorWallClock((e.currentTarget as HTMLInputElement).value, timeValue)} class="w-full border border-shadow bg-background px-2.5 py-1.5 text-sm font-mono text-primary focus:border-primary">
			</label>

			<label class="flex flex-col gap-1 text-xs font-mono text-secondary">
				<span>基准时间</span>
				<input type="time" value={timeValue} onchange={e => applyAnchorWallClock(dateValue, (e.currentTarget as HTMLInputElement).value)} class="w-full border border-shadow bg-background px-2.5 py-1.5 text-sm font-mono text-primary focus:border-primary">
			</label>
		</div>

		<!-- 24 小时拖动滑块 -->
		<div class="flex flex-col gap-1.5 pt-1">
			<div class="flex items-center justify-between text-xs font-mono text-secondary">
				<span>拖动调节基准时区时刻（{getTimezoneEntry(anchorId).city}）</span>
				<span class="text-primary font-bold">{timeValue}</span>
			</div>
			<input type="range" min={0} max={1425} step={15} value={Math.floor(anchorMinutesOfDay / 15) * 15} oninput={e => onSliderChange(Number((e.currentTarget as HTMLInputElement).value))} aria-label="调节基准时区时刻" class="w-full accent-accent cursor-pointer">
			<div class="flex justify-between text-[0.7rem] font-mono text-weak select-none">
				<span>00:00</span>
				<span>06:00</span>
				<span>12:00</span>
				<span>18:00</span>
				<span>23:45</span>
			</div>
		</div>
	</section>

	<!-- 时区卡片列表 -->
	<section class="flex flex-col gap-3">
		{#each zoneCards as card (card.id)}
			{@const isAnchor = card.id === anchorId}
			<article class="p-4 border transition-colors flex flex-col gap-3" class:border-primary={isAnchor} class:bg-block={isAnchor} class:border-shadow={!isAnchor} class:bg-block-soft={!isAnchor}>
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div class="flex flex-col gap-1 min-w-0">
						<div class="flex flex-wrap items-center gap-2">
							<span class={card.period.tone} aria-hidden="true">
								<Icon name={card.period.icon} size={16} title={card.period.label} />
							</span>
							<h2 class="text-base sm:text-lg font-bold leading-snug">{card.entry.city}</h2>
							<span class="text-xs font-mono text-secondary">{card.entry.region}</span>
							<span class="px-1.5 py-0.5 text-[0.7rem] font-mono border border-shadow bg-background text-primary">
								{card.offsetText}
							</span>
							{#if card.dst}
								<span class="px-1.5 py-0.5 text-[0.7rem] font-mono border border-warning/50 text-warning"> 夏令时 </span>
							{/if}
							{#if isAnchor}
								<span class="px-1.5 py-0.5 text-[0.7rem] font-mono bg-primary text-background">基准</span>
							{:else}
								<span class="text-xs font-mono text-secondary">{card.diffText}</span>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2 text-xs font-mono text-secondary">
							<span>{card.id}</span>
							<span>·</span>
							<span>{card.display.dateText}</span>
							<span class="px-1.5 py-0.2 border border-shadow/80" class:text-accent={card.dayLabel === "明天"} class:text-warning={card.dayLabel === "昨天"}>
								{card.dayLabel}
							</span>
							{#if card.isWorkHour}
								<span class="text-accent">· 工作时间</span>
							{/if}
						</div>
					</div>

					<div class="flex items-center justify-between sm:justify-end gap-4 shrink-0">
						<div class="font-mono text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-primary">
							{card.display.timeText}
						</div>

						<div class="flex items-center gap-1 text-secondary">
							{#if !isAnchor}
								<button type="button" class="p-1.5 hover:text-primary transition-colors" aria-label={`将 ${card.entry.city} 设为基准`} onclick={() => setAnchor(card.id)}>
									<Icon name="lucide--pin" size={15} title="设为基准" />
								</button>
							{/if}
							<button type="button" class="p-1.5 hover:text-primary transition-colors" aria-label={`复制 ${card.entry.city} 时间`} onclick={() => copyText(card.copyPayload, card.entry.city)}>
								<Icon name="lucide--copy" size={15} title="复制时间" />
							</button>
							{#if zoneIds.length > 1}
								<button type="button" class="p-1.5 hover:text-danger transition-colors" aria-label={`移除 ${card.entry.city}`} onclick={() => removeZone(card.id)}>
									<Icon name="lucide--x" size={15} title="移除" />
								</button>
							{/if}
						</div>
					</div>
				</div>

				<!-- 24 小时日夜进度条（09:00-18:00 高亮为工作时段） -->
				<div class="relative h-2 w-full bg-background border border-shadow/70 overflow-hidden" aria-hidden="true">
					<div class="absolute inset-y-0 bg-accent/25 border-x border-accent/40" style="left: 37.5%; width: 37.5%;"></div>
					<div class="absolute top-0 bottom-0 w-0.5 bg-primary" style={`left: clamp(0%, ${card.percent.toFixed(2)}%, calc(100% - 2px));`}></div>
				</div>
			</article>
		{/each}
	</section>

	<!-- 添加时区 & 时间戳互转 -->
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
		<!-- 添加城市 / 时区 -->
		<section class="surface-card p-4 flex flex-col gap-3">
			<div class="flex items-center justify-between gap-2">
				<h3 class="text-sm font-bold font-mono inline-flex items-center gap-1.5">
					<Icon name="lucide--globe" size={15} />
					<span>添加时区</span>
				</h3>
				<button type="button" class="text-xs font-mono text-secondary hover:text-primary link" onclick={resetZones}>恢复默认列表</button>
			</div>

			<div class="flex items-center gap-2 border-b border-weak focus-within:border-primary pb-1 transition-colors">
				<Icon name="lucide--search" size={14} class="text-weak" />
				<input type="search" bind:value={addQuery} placeholder="输入城市中文名或 IANA 名称（如 悉尼 / Paris / PST）" class="w-full text-sm bg-transparent placeholder:text-weak">
			</div>

			{#if searchResults.length > 0}
				<div class="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto pt-1">
					{#each searchResults as z (z.id)}
						<button type="button" class="btn-tag text-xs font-mono" onclick={() => addZone(z.id)}>+ {z.city} · {z.id}</button>
					{/each}
				</div>
			{:else if addQuery.trim()}
				<p class="text-xs text-secondary">未找到匹配的未添加时区</p>
			{:else}
				<div class="flex flex-wrap gap-1.5">
					{#each allZones.filter(z => !zoneIds.includes(z.id)).slice(0, 10) as z (z.id)}
						<button type="button" class="btn-tag text-xs font-mono" onclick={() => addZone(z.id)}>+ {z.city}</button>
					{/each}
				</div>
			{/if}
		</section>

		<!-- 时间戳与 ISO 互转 -->
		<section class="surface-card p-4 flex flex-col gap-3">
			<h3 class="text-sm font-bold font-mono inline-flex items-center gap-1.5">
				<Icon name="lucide--hash" size={15} />
				<span>时间戳 / ISO 互转</span>
			</h3>

			<div class="flex flex-col gap-2 text-xs font-mono">
				<div class="flex items-center justify-between gap-2 border-b border-dashed border-shadow pb-1.5">
					<span class="text-secondary">Unix (秒)</span>
					<button type="button" class="text-primary hover:text-link transition-colors tabular-nums" onclick={() => copyText(String(unixSeconds), "Unix 秒")}>
						{unixSeconds}
					</button>
				</div>
				<div class="flex items-center justify-between gap-2 border-b border-dashed border-shadow pb-1.5">
					<span class="text-secondary">Unix (毫秒)</span>
					<button type="button" class="text-primary hover:text-link transition-colors tabular-nums" onclick={() => copyText(String(epochMs), "Unix 毫秒")}>
						{epochMs}
					</button>
				</div>
				<div class="flex items-center justify-between gap-2 border-b border-dashed border-shadow pb-1.5">
					<span class="text-secondary">ISO 8601</span>
					<button type="button" class="text-primary hover:text-link transition-colors truncate" onclick={() => copyText(isoString, "ISO 8601")}>
						{isoString}
					</button>
				</div>
			</div>

			<form
				class="flex gap-2 pt-1"
				onsubmit={e => {
					e.preventDefault();
					handleParseInstant();
				}}
			>
				<input type="text" bind:value={parseInput} placeholder="粘贴 Unix 时间戳或 ISO 字符串回车定位…" class="flex-1 min-w-0 border border-shadow bg-background px-2.5 py-1.5 text-xs font-mono text-primary placeholder:text-weak focus:border-primary">
				<button type="submit" class="btn-outline text-xs shrink-0">解析</button>
			</form>
			{#if parseError}
				<p class="text-xs text-danger font-mono">{parseError}</p>
			{/if}
		</section>
	</div>
</div>

{#if toast}
	<div role="status" class="fixed bottom-6 left-1/2 -translate-x-1/2 z-5000 px-4 py-2 text-xs font-mono bg-primary text-background shadow-md">
		{toast}
	</div>
{/if}

<style>
.bg-block-soft {
	background-color: color-mix(in srgb, var(--block-color) 45%, transparent);
}
</style>
