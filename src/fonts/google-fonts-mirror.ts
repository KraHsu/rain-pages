import { createHash } from "node:crypto";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { FontProvider } from "astro";
import type { FontFaceData } from "unifont";
import { parse, findAll, generate, type Atrule, type CssNode } from "css-tree";

const MIRROR_ORIGIN = "https://fonts.loli.net";
const OFFICIAL_ORIGIN = "https://fonts.googleapis.com";
const WOFF2_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const CACHE_DIR = resolve(process.cwd(), "node_modules/.cache/rain-fonts");
const CONCURRENCY = 8;

function sha256(input: string): string {
	return createHash("sha256").update(input).digest("hex").slice(0, 24);
}

async function fileExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

async function fetchWithRetry(url: string, retries = 4): Promise<Response> {
	let lastError: unknown;
	for (let attempt = 1; attempt <= retries; attempt++) {
		try {
			const response = await fetch(url, {
				headers: { "User-Agent": WOFF2_UA },
				signal: AbortSignal.timeout(15000)
			});
			if (response.ok) return response;
			lastError = new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
		} catch (error) {
			lastError = error;
		}
		if (attempt < retries) {
			await new Promise(resolve => setTimeout(resolve, 350 * attempt));
		}
	}
	throw lastError;
}

async function ensureCachedFile(url: string, ext = ".woff2"): Promise<string> {
	const target = resolve(CACHE_DIR, `${sha256(url)}${ext}`);
	if (await fileExists(target)) return target;

	const response = await fetchWithRetry(url);
	const buffer = Buffer.from(await response.arrayBuffer());
	const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	await writeFile(tmp, buffer);
	await rename(tmp, target);
	return target;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length);
	let cursor = 0;

	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (cursor < items.length) {
			const index = cursor++;
			results[index] = await worker(items[index]);
		}
	});

	await Promise.all(runners);
	return results;
}

/**
 * Resilient Google Fonts provider:
 * - Uses fonts.loli.net mirror locally and official fonts.googleapis.com in CI
 * - Downloads font slices with bounded concurrency + retries into a shared disk cache
 *   (node_modules/.cache/rain-fonts), preventing Astro's uncapped Promise.all bursts
 *   and sharing cache across both `astro dev` and `astro build`.
 */
export default function GoogleFontsResilient(options?: { origin?: string }): FontProvider {
	const useMirror = process.env.GOOGLE_FONTS_MIRROR === "1" || (process.env.GOOGLE_FONTS_MIRROR !== "0" && process.env.CI !== "true");
	const origin = options?.origin ?? (useMirror ? MIRROR_ORIGIN : OFFICIAL_ORIGIN);

	return {
		name: "Google Fonts (Resilient)",
		resolveFont: async ({ familyName, weights }) => {
			await mkdir(CACHE_DIR, { recursive: true });

			const weightList = (weights?.length ? weights : ["400", "700"])
				.map(w => String(w).trim())
				.filter(Boolean)
				.sort((a, b) => Number(a) - Number(b));

			const cssURL = new URL("/css2", origin);
			cssURL.searchParams.set("family", `${familyName}:wght@${weightList.join(";")}`);
			cssURL.searchParams.set("display", "swap");

			const cssCachePath = resolve(CACHE_DIR, `css-${sha256(cssURL.href)}.css`);
			let style: string;
			if (await fileExists(cssCachePath)) {
				style = await readFile(cssCachePath, "utf8");
			} else {
				const response = await fetchWithRetry(cssURL.href);
				style = await response.text();
				const tmp = `${cssCachePath}.${process.pid}.tmp`;
				await writeFile(tmp, style, "utf8");
				await rename(tmp, cssCachePath);
			}

			const css = parse(style);
			const fontFaces = findAll(css, node => node.type === "Atrule" && node.name === "font-face") as Atrule[];

			const remoteUrls = new Set<string>();
			const fonts: FontFaceData[] = fontFaces
				.map(fontFace => {
					const font: FontFaceData = { src: [] };
					fontFace.block?.children.forEach(declaration => {
						if (declaration.type !== "Declaration") return;
						const property = declaration.property;
						let value: CssNode | null | undefined;

						if (declaration.value.type === "Value") {
							switch (property) {
								case "src": {
									const children = Array.from(declaration.value.children);
									children.forEach((node, index) => {
										if (node.type === "Function") {
											if (node.name === "local" && node.children.first?.type === "String") {
												font.src.push({ name: node.children.first.value });
											}
										} else if (node.type === "Url") {
											const next = children[index + 1];
											let format: string | undefined;
											if (
												next &&
												next.type === "Function" &&
												next.name === "format" &&
												next.children.first?.type === "String"
											) {
												format = next.children.first.value;
											}
											const resolved = new URL(node.value, cssURL).href;
											remoteUrls.add(resolved);
											font.src.push({ url: resolved, format });
										}
									});
									break;
								}

								case "font-style":
									value = declaration.value.children.first;
									if (value?.type === "Identifier") font.style = value.name;
									break;

								case "font-weight":
									value = declaration.value.children.first;
									if (value?.type === "Number") font.weight = value.value;
									break;

								case "unicode-range":
									font.unicodeRange = generate(declaration.value)
										.split(",")
										.map(range => range.trim());
									break;
							}
						}
					});

					return font;
				})
				.filter(font => font.src.length > 0);

			// Download all remote slices with bounded concurrency & retries, then map to local paths.
			const urlList = Array.from(remoteUrls);
			const localPaths = await mapWithConcurrency(urlList, CONCURRENCY, url => ensureCachedFile(url));
			const localMap = new Map<string, string>(urlList.map((url, idx) => [url, localPaths[idx]]));

			for (const font of fonts) {
				font.src = font.src.map(source => {
					if ("url" in source) {
						const localPath = localMap.get(source.url);
						if (localPath) return { ...source, url: localPath };
					}
					return source;
				});
			}

			return { fonts };
		}
	};
}
