// @ts-check
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve } from "node:path";
import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";
import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";

import siteConfig from "./site.config";
import GoogleFontsResilient from "./src/fonts/google-fonts-mirror";
import ZeoSevenFonts from "./src/fonts/zeo-seven-fonts";

/** Mirror nginx directory-index behavior for standalone static pages under public/pages/ in dev. */
function publicPagesIndexPlugin() {
	const publicDir = resolve(process.cwd(), "public");
	return {
		name: "public-pages-index",
		configureServer(server: {
			middlewares: {
				use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void;
			};
		}) {
			server.middlewares.use((req, res, next) => {
				if (!req.url) return next();
				const [pathname, search = ""] = req.url.split("?");
				if (!pathname.startsWith("/pages/")) return next();

				const cleanPath = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
				const indexFile = resolve(publicDir, `.${cleanPath}/index.html`);
				if (!indexFile.startsWith(resolve(publicDir, "pages")) || !existsSync(indexFile)) return next();

				if (!pathname.endsWith("/")) {
					res.statusCode = 302;
					res.setHeader("Location", `${pathname}/${search ? `?${search}` : ""}`);
					res.end();
					return;
				}

				req.url = `${pathname}index.html${search ? `?${search}` : ""}`;
				next();
			});
		}
	};
}

// https://astro.build/config
export default defineConfig({
	site: siteConfig.site,
	trailingSlash: "ignore",
	vite: {
		plugins: [tailwindcss(), publicPagesIndexPlugin()],
		// three.js is one ~550 kB chunk that only /works/luv-ae loads, on demand.
		build: { chunkSizeWarningLimit: 600 }
	},
	integrations: [svelte(), sitemap()],
	fonts: [
		{
			name: "Noto Serif",
			provider: fontProviders.fontsource(),
			weights: [400, 700],
			optimizedFallbacks: false,
			fallbacks: ["Noto Serif", "Georgia", "Times New Roman", "serif"],
			cssVariable: "--font-noto-serif"
		},
		{
			name: "Noto Serif SC",
			provider: GoogleFontsResilient(),
			weights: [400, 700],
			optimizedFallbacks: false,
			fallbacks: ["Noto Serif SC", "Source Han Serif SC", "STSong", "Songti SC", "SimSun", "serif"],
			cssVariable: "--font-noto-serif-sc"
		},
		{
			name: "Playwrite MX",
			provider: fontProviders.fontsource(),
			weights: [100],
			display: "block",
			fallbacks: ["Apple Chancery", "Segoe Script", "cursive"],
			cssVariable: "--font-playwrite-mx"
		},
		{
			name: "Maple Mono NF CN",
			provider: ZeoSevenFonts(),
			optimizedFallbacks: false,
			fallbacks: [
				"Maple Mono NF CN",
				"Maple Mono NF",
				"Maple Mono CN",
				"Maple Mono",
				"Consolas",
				"Monaco",
				"Cascadia Code",
				"Courier New",
				"monospace"
			],
			cssVariable: "--font-maple-mono-nf-cn"
		},
		{
			name: "The Peak Font Plus",
			provider: ZeoSevenFonts(),
			optimizedFallbacks: false,
			fallbacks: ["Georgia", "STSong", "serif"],
			cssVariable: "--font-the-peak-font-plus"
		}
	]
});
