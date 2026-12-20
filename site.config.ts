import defineSiteConfig from "./src/lib/config";

export default defineSiteConfig({
	site: "https://pages.krahsu.top",
	title: "枢衡の工坊",
	prologue: "Small tools, static pages, and playful experiments.\n—— 零散工具、静态页面与个人作品集",
	description: "KraHsu 的个人工具、实验与静态页面作品集合",
	theme: {
		preset: "catppuccin",
		mode: "system",
		showToggle: true
	},
	author: {
		name: "KraHsu",
		email: "charles040318@gmail.com",
		link: "https://blog.krahsu.top",
		blog: "https://blog.krahsu.top",
		github: "https://github.com/KraHsu/rain-pages"
	},
	copyright: {
		year: "2026",
		license: "MIT",
		licenseUrl: "https://opensource.org/licenses/MIT"
	}
});
