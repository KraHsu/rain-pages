export type PageCategory = "tool" | "work" | "experiment";

export type PageMode = "astro" | "static" | "external";

export type PageStatus = "stable" | "wip" | "archived";

export interface PageItem {
	/** 唯一标识 */
	slug: string;
	/** 页面名称 */
	title: string;
	/** 简短介绍 */
	description: string;
	/** 访问路径：Astro 页面 (/tools/xxx)、独立静态页 (/pages/xxx/) 或外链 (https://...) */
	href: string;
	/** 所属分类 */
	category: PageCategory;
	/** 页面形态：astro = 统一主题组件页，static = public/pages 独立静态页，external = 外部链接 */
	mode: PageMode;
	/** 标签列表，用于检索与筛选 */
	tags: string[];
	/** Iconify 图标名（可选），例如 "lucide--braces" */
	icon?: `${string}--${string}`;
	/** 最近更新日期（YYYY-MM-DD） */
	updatedAt?: string;
	/** 置顶推荐 */
	featured?: boolean;
	/** 状态标记 */
	status?: PageStatus;
	/** 源码或相关仓库地址（可选） */
	source?: string;
}

export const categoryMeta: Record<PageCategory, { label: string; icon: `${string}--${string}` }> = {
	tool: { label: "工具", icon: "lucide--wrench" },
	work: { label: "作品", icon: "lucide--sparkles" },
	experiment: { label: "实验", icon: "lucide--flask-conical" }
};

export const modeMeta: Record<PageMode, { label: string; title: string; icon: `${string}--${string}` }> = {
	astro: { label: "站内", title: "站内页面", icon: "lucide--layout-template" },
	static: { label: "独立页", title: "独立静态页面", icon: "lucide--file-code-2" },
	external: { label: "外链", title: "外部链接", icon: "lucide--arrow-up-right" }
};

/**
 * 作品与工具总清单（单一数据源）
 * 新增页面只需在此追加条目即可自动出现在首页、分类页和站内搜索中。
 */
export const catalog: PageItem[] = [
	{
		slug: "timezone",
		title: "时区转换",
		description: "多城市世界时钟、24 小时滑动对照、夏令时识别与时间戳互转。",
		href: "/tools/timezone",
		category: "tool",
		mode: "astro",
		tags: ["时间", "时区", "效率"],
		icon: "lucide--globe",
		updatedAt: "2026-12-20",
		featured: true,
		status: "stable"
	},
	{
		slug: "luv-ae",
		title: "LuV 矿物处理 · 工艺拓扑",
		description: "GTNH 2.9.0 LuV 阶段 ME 矿物处理拓扑设计，覆盖 17 个工艺环节、338 种粗矿追踪、物料连线与外部补料网络。",
		href: "/works/luv-ae",
		category: "work",
		mode: "astro",
		tags: ["GTNH", "AE2", "拓扑设计"],
		icon: "lucide--network",
		updatedAt: "2026-12-22",
		featured: true,
		status: "stable"
	}
];

export function getCatalogByCategories(categories?: PageCategory[]): PageItem[] {
	const items = categories?.length ? catalog.filter(item => categories.includes(item.category)) : [...catalog];
	return items.sort((a, b) => {
		const pinDiff = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
		if (pinDiff !== 0) return pinDiff;
		return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
	});
}

export function getCatalogTags(items: PageItem[]): string[] {
	const set = new Set<string>();
	for (const item of items) {
		for (const tag of item.tags) set.add(tag);
	}
	return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
}
