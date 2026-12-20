export interface TimezoneEntry {
	id: string;
	city: string;
	region: string;
	keywords?: string;
}

export const POPULAR_TIMEZONES: TimezoneEntry[] = [
	{ id: "Asia/Shanghai", city: "北京 / 上海", region: "中国", keywords: "beijing shanghai china cst cn" },
	{ id: "Asia/Hong_Kong", city: "香港", region: "中国", keywords: "hong kong hk hkt" },
	{ id: "Asia/Taipei", city: "台北", region: "中国", keywords: "taipei tw" },
	{ id: "Asia/Tokyo", city: "东京", region: "日本", keywords: "tokyo japan jp jst" },
	{ id: "Asia/Seoul", city: "首尔", region: "韩国", keywords: "seoul korea kr kst" },
	{ id: "Asia/Singapore", city: "新加坡", region: "新加坡", keywords: "singapore sg sgt" },
	{ id: "Asia/Bangkok", city: "曼谷", region: "泰国", keywords: "bangkok thailand ict" },
	{ id: "Asia/Kolkata", city: "新德里 / 孟买", region: "印度", keywords: "india delhi mumbai kolkata ist" },
	{ id: "Asia/Dubai", city: "迪拜", region: "阿联酋", keywords: "dubai uae gst" },
	{ id: "Europe/Moscow", city: "莫斯科", region: "俄罗斯", keywords: "moscow russia msk" },
	{ id: "Europe/Istanbul", city: "伊斯坦布尔", region: "土耳其", keywords: "istanbul turkey trt" },
	{ id: "Europe/Berlin", city: "柏林", region: "德国", keywords: "berlin germany cet cest" },
	{ id: "Europe/Paris", city: "巴黎", region: "法国", keywords: "paris france cet cest" },
	{ id: "Europe/Amsterdam", city: "阿姆斯特丹", region: "荷兰", keywords: "amsterdam netherlands cet" },
	{ id: "Europe/Zurich", city: "苏黎世", region: "瑞士", keywords: "zurich switzerland cet" },
	{ id: "Europe/London", city: "伦敦", region: "英国", keywords: "london uk gmt bst" },
	{ id: "UTC", city: "协调世界时", region: "UTC / GMT", keywords: "utc gmt greenwich zulu" },
	{ id: "America/New_York", city: "纽约", region: "美国东部", keywords: "new york nyc us est edt eastern" },
	{ id: "America/Toronto", city: "多伦多", region: "加拿大东部", keywords: "toronto canada est edt" },
	{ id: "America/Chicago", city: "芝加哥", region: "美国中部", keywords: "chicago us cst cdt central" },
	{ id: "America/Denver", city: "丹佛", region: "美国山地", keywords: "denver us mst mdt mountain" },
	{ id: "America/Los_Angeles", city: "洛杉矶 / 旧金山", region: "美国西部", keywords: "los angeles san francisco silicon valley pst pdt pacific" },
	{ id: "America/Vancouver", city: "温哥华", region: "加拿大西部", keywords: "vancouver canada pst pdt" },
	{ id: "America/Sao_Paulo", city: "圣保罗", region: "巴西", keywords: "sao paulo brazil brt" },
	{ id: "Australia/Sydney", city: "悉尼", region: "澳大利亚", keywords: "sydney australia aest aedt" },
	{ id: "Australia/Melbourne", city: "墨尔本", region: "澳大利亚", keywords: "melbourne australia aest aedt" },
	{ id: "Pacific/Auckland", city: "奥克兰", region: "新西兰", keywords: "auckland new zealand nzst nzdt" },
	{ id: "Pacific/Honolulu", city: "檀香山", region: "夏威夷", keywords: "honolulu hawaii hst" }
];

export const DEFAULT_ZONE_IDS = ["Asia/Shanghai", "Asia/Tokyo", "Europe/London", "America/New_York", "America/Los_Angeles", "UTC"];

const popularMap = new Map(POPULAR_TIMEZONES.map(z => [z.id, z]));

export function getTimezoneEntry(id: string): TimezoneEntry {
	const known = popularMap.get(id);
	if (known) return known;
	const parts = id.split("/");
	const city = (parts.at(-1) ?? id).replace(/_/g, " ");
	const region = parts.length > 1 ? parts.slice(0, -1).join(" / ").replace(/_/g, " ") : "IANA";
	return { id, city, region };
}

export function getAllTimezones(): TimezoneEntry[] {
	const supported =
		typeof Intl !== "undefined" && "supportedValuesOf" in Intl
			? (Intl.supportedValuesOf("timeZone") as string[])
			: POPULAR_TIMEZONES.map(z => z.id);

	const seen = new Set<string>();
	const result: TimezoneEntry[] = [];

	for (const entry of POPULAR_TIMEZONES) {
		seen.add(entry.id);
		result.push(entry);
	}
	for (const id of supported) {
		if (seen.has(id)) continue;
		seen.add(id);
		result.push(getTimezoneEntry(id));
	}
	return result;
}

export interface ZonedParts {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
	dateKey: string;
}

export function getZonedParts(epochMs: number, timeZone: string): ZonedParts {
	const dtf = new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23"
	});
	const map: Record<string, string> = {};
	for (const part of dtf.formatToParts(new Date(epochMs))) {
		if (part.type !== "literal") map[part.type] = part.value;
	}
	const year = Number(map.year);
	const month = Number(map.month);
	const day = Number(map.day);
	const hour = Number(map.hour) % 24;
	const minute = Number(map.minute);
	const second = Number(map.second);
	return {
		year,
		month,
		day,
		hour,
		minute,
		second,
		dateKey: `${map.year}-${map.month}-${map.day}`
	};
}

/** Return UTC offset in minutes for a timezone at a given epoch timestamp (e.g., Asia/Shanghai -> +480). */
export function getOffsetMinutes(epochMs: number, timeZone: string): number {
	const p = getZonedParts(epochMs, timeZone);
	const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
	return Math.round((asUtc - Math.floor(epochMs / 1000) * 1000) / 60000);
}

/** Detect whether a timezone is currently observing Daylight Saving Time at epochMs. */
export function isDstActive(epochMs: number, timeZone: string): boolean {
	const year = new Date(epochMs).getUTCFullYear();
	const jan = getOffsetMinutes(Date.UTC(year, 0, 15, 12, 0, 0), timeZone);
	const jul = getOffsetMinutes(Date.UTC(year, 6, 15, 12, 0, 0), timeZone);
	if (jan === jul) return false;
	const current = getOffsetMinutes(epochMs, timeZone);
	return current === Math.max(jan, jul);
}

export function formatUtcOffset(minutes: number): string {
	const sign = minutes >= 0 ? "+" : "-";
	const abs = Math.abs(minutes);
	const h = Math.floor(abs / 60);
	const m = abs % 60;
	return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, "0")}`;
}

export function formatHourDiff(diffMinutes: number): string {
	if (diffMinutes === 0) return "基准";
	const sign = diffMinutes > 0 ? "+" : "-";
	const abs = Math.abs(diffMinutes);
	const h = Math.floor(abs / 60);
	const m = abs % 60;
	return m === 0 ? `${sign}${h}h` : `${sign}${h}h${m}m`;
}

/** Convert wall-clock date/time components in a given timezone to UTC epoch ms. */
export function zonedWallClockToEpoch(
	year: number,
	month: number,
	day: number,
	hour: number,
	minute: number,
	second: number,
	timeZone: string
): number {
	const guess = Date.UTC(year, month - 1, day, hour, minute, second);
	const off1 = getOffsetMinutes(guess, timeZone);
	const refined = guess - off1 * 60000;
	const off2 = getOffsetMinutes(refined, timeZone);
	return guess - off2 * 60000;
}

export function getDayOffsetLabel(targetDateKey: string, anchorDateKey: string): string {
	if (targetDateKey === anchorDateKey) return "今天";
	const [ty, tm, td] = targetDateKey.split("-").map(Number);
	const [ay, am, ad] = anchorDateKey.split("-").map(Number);
	const diffDays = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(ay, am - 1, ad)) / 86400000);
	if (diffDays === 1) return "明天";
	if (diffDays === -1) return "昨天";
	return diffDays > 0 ? `+${diffDays}天` : `${diffDays}天`;
}

export function formatZoneDisplay(epochMs: number, timeZone: string, use24h: boolean, showSeconds: boolean) {
	const date = new Date(epochMs);
	const timeText = new Intl.DateTimeFormat("zh-CN", {
		timeZone,
		hour: "2-digit",
		minute: "2-digit",
		second: showSeconds ? "2-digit" : undefined,
		hour12: !use24h
	}).format(date);

	const dateText = new Intl.DateTimeFormat("zh-CN", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		weekday: "short"
	}).format(date);

	return { timeText, dateText };
}

/** Parse a user-supplied Unix timestamp (seconds or ms) or ISO/date string into epoch ms. */
export function parseInstantInput(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;

	if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
		const num = Number(trimmed);
		if (!Number.isFinite(num)) return null;
		// Treat 11+ digits (or >= 1e11) as milliseconds, otherwise seconds.
		return Math.abs(num) >= 1e11 ? Math.round(num) : Math.round(num * 1000);
	}

	const parsed = Date.parse(trimmed);
	return Number.isNaN(parsed) ? null : parsed;
}
