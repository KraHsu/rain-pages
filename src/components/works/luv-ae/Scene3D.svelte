<script lang="ts">
import { onMount, untrack } from "svelte";
import Icon from "$components/Icon.svelte";
import BlockIcon from "./BlockIcon.svelte";
import { sceneBounds, type Scene, type ScenePart } from "$lib/luv-ae-3d";
import type { BlockViewer } from "$lib/luv-ae-three";

interface Props {
	scene: Scene;
	/** Names the drawing for screen readers. */
	label: string;
	/** Narrow layout for the inspector: lower viewport, list below. */
	compact?: boolean;
}

let { scene, label, compact = false }: Props = $props();

let root = $state<HTMLElement>();
let host = $state<HTMLDivElement>();
let flat = $state<HTMLCanvasElement>();
let viewer = $state.raw<BlockViewer>();
let mode = $state<"idle" | "loading" | "webgl" | "flat">("idle");
let problem = $state("");
let picked = $state.raw({ scene: null as Scene | null, part: "" });
let hovered = $state("");
let cut = $state.raw({ scene: null as Scene | null, layers: 0 });

let height = $derived(Math.ceil(sceneBounds(scene).max[1]));
// Both reset by themselves when another scene is shown.
let selected = $derived(picked.scene === scene ? picked.part : "");
let layers = $derived(cut.scene === scene ? cut.layers : height);
let current = $derived(scene.parts.find(p => p.key === selected));
let hoverPart = $derived(scene.parts.find(p => p.key === hovered));

const pick = (part: string) => (picked = { scene, part: part === selected ? "" : part });
const isDark = () => {
	const theme = document.documentElement.dataset.theme;
	return theme ? theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
};

function useFlat(reason: string) {
	viewer?.dispose();
	viewer = undefined;
	problem = reason;
	mode = "flat";
}

function report(err: unknown) {
	problem = err instanceof Error ? err.message : "3D 视图出错";
}

/** Ask before downloading three.js, which cannot do anything without WebGL 2. */
function hasWebgl() {
	const context = document.createElement("canvas").getContext("webgl2");
	context?.getExtension("WEBGL_lose_context")?.loseContext();
	return Boolean(context);
}

async function start() {
	if (mode !== "idle") return;
	if (!hasWebgl()) return useFlat("当前浏览器没有可用的 WebGL");
	mode = "loading";
	try {
		const { BlockViewer: Viewer } = await import("$lib/luv-ae-three");
		if (!host) return;
		viewer = new Viewer(host, {
			dark: isDark(),
			label,
			onpick: pick,
			onhover: part => (hovered = part),
			onreset: reset,
			onlost: () => useFlat("显卡上下文已丢失")
		});
		mode = "webgl";
	} catch {
		useFlat("3D 视图没能启动");
	}
}

onMount(() => {
	const near = new IntersectionObserver(
		entries => {
			if (!entries.some(e => e.isIntersecting)) return;
			near.disconnect();
			start();
		},
		{ rootMargin: "200px" }
	);
	if (root) near.observe(root);
	const theme = new MutationObserver(() => viewer?.setDark(isDark()));
	theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
	const scheme = window.matchMedia("(prefers-color-scheme: dark)");
	const onScheme = () => viewer?.setDark(isDark());
	scheme.addEventListener("change", onScheme);
	return () => {
		near.disconnect();
		theme.disconnect();
		scheme.removeEventListener("change", onScheme);
		viewer?.dispose();
	};
});

$effect(() => {
	const v = viewer;
	const next = scene;
	if (v) untrack(() => v.setScene(next)).catch(report);
});

$effect(() => {
	viewer?.setLabel(label);
});

$effect(() => {
	viewer?.select(selected).catch(report);
});

$effect(() => {
	viewer?.setMaxY(layers >= height ? Infinity : layers).catch(report);
});

$effect(() => {
	const canvas = flat;
	if (mode !== "flat" || !canvas) return;
	const [now, options] = [scene, { selected, maxY: layers >= height ? Infinity : layers }];
	import("$lib/luv-ae-mesh").then(m => m.drawIsometric(canvas, now, options)).catch(report);
});

function reset() {
	picked = { scene, part: "" };
	cut = { scene, layers: height };
	viewer?.reset();
}

const countOf = (part: ScenePart) => (part.count > 1 ? `×${part.count}` : "");
</script>

<figure bind:this={root} class="scene3d" class:scene3d-compact={compact}>
	<div class="scene3d-view dot-paper">
		<div bind:this={host} class="scene3d-host" hidden={mode === "flat"}></div>
		{#if mode === "flat"}
			<canvas bind:this={flat} class="scene3d-flat" aria-label={`${label}，固定视角图`}></canvas>
		{:else if mode !== "webgl"}
			<span class="scene3d-wait"><Icon name="svg-spinners--ring-resize" size={20} />正在载入 3D 视图…</span>
		{/if}
		{#if hoverPart || current}
			{@const shown = hoverPart ?? current}
			<span class="scene3d-tip">{shown?.name}{shown?.paint ? ` · ${shown.paint}` : ""}</span>
		{/if}
	</div>

	<div class="scene3d-bar">
		{#if mode === "flat"}
			<span class="text-secondary">{problem}，已改用固定视角图。</span>
		{:else}
			<div class="flex">
				<button type="button" class="bp-zoom" onclick={() => viewer?.zoom(0.8)} aria-label="放大">＋</button>
				<button type="button" class="bp-zoom" onclick={() => viewer?.zoom(1.25)} aria-label="缩小">－</button>
				<button type="button" class="bp-zoom" onclick={reset}>复位</button>
			</div>
		{/if}
		{#if height > 1}
			<label class="scene3d-layers">
				<span>显示 {layers}/{height} 层</span>
				<input type="range" min="1" max={height} step="1" value={layers} oninput={e => (cut = { scene, layers: Number(e.currentTarget.value) })}>
			</label>
		{/if}
		{#if mode !== "flat"}
			<span class="scene3d-hint">拖动旋转，Shift 拖动平移，点一下视图后滚轮缩放</span>
			{#if problem}
				<span class="text-danger">{problem}</span>
			{/if}
		{/if}
	</div>

	<figcaption class="scene3d-parts">
		{#each scene.parts as part (part.key)}
			<button type="button" class="scene3d-part" aria-pressed={part.key === selected} onclick={() => pick(part.key)}>
				<BlockIcon tex={part.icon} tint={part.tint} size={24} />
				<span class="min-w-0">
					<strong>
						{part.name}
						{#if part.paint && part.paint !== "无色"}
							<i class="scene3d-paint" data-paint={part.paint}>{part.paint}</i>
						{/if}
						{#if countOf(part)}
							<span class="font-mono">{countOf(part)}</span>
						{/if}
					</strong>
					{#if part.detail}
						<small>{part.detail}</small>
					{/if}
				</span>
			</button>
			{#if part.key === selected && part.url}
				<a href={`#${part.url}`} class="btn-tag text-xs self-start ml-9">打开环节子图 →</a>
			{/if}
		{/each}
	</figcaption>
</figure>

<style>
.scene3d {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	border: 1px solid var(--shadow-color);
	background-color: var(--background-color);
	font-size: 0.75rem;
}

.scene3d-view {
	position: relative;
	height: clamp(18rem, 52vh, 32rem);
	overflow: hidden;
}

.scene3d-host,
.scene3d-flat {
	display: block;
	width: 100%;
	height: 100%;
}

.scene3d-host {
	cursor: grab;
}

.scene3d-host:active {
	cursor: grabbing;
}

.scene3d-host[hidden] {
	display: none;
}

.scene3d-host :global(canvas:focus-visible) {
	outline-offset: -2px;
}

.scene3d-wait {
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 0.5rem;
	color: var(--luv-ink-secondary);
	pointer-events: none;
}

.scene3d-tip {
	position: absolute;
	top: 0.5rem;
	left: 0.5rem;
	max-width: calc(100% - 1rem);
	padding: 0.15rem 0.5rem;
	border: 1px solid var(--primary-color);
	background-color: var(--background-color);
	font-weight: 600;
	pointer-events: none;
}

.scene3d-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.375rem 0.875rem;
	padding: 0.5rem;
	border-block: 1px solid var(--shadow-color);
	background-color: color-mix(in srgb, var(--block-color) 55%, var(--background-color));
}

.scene3d-layers {
	display: inline-flex;
	align-items: center;
	gap: 0.5rem;
	white-space: nowrap;
}

.scene3d-layers input {
	width: 7rem;
	accent-color: var(--luv-ink-accent);
}

.scene3d-hint {
	color: var(--luv-ink-secondary);
}

.scene3d-parts {
	display: flex;
	flex-direction: column;
	max-height: 18rem;
	overflow-y: auto;
	overscroll-behavior: contain;
}

.scene3d-part {
	display: flex;
	align-items: flex-start;
	gap: 0.625rem;
	padding: 0.4rem 0.625rem;
	text-align: left;
	line-height: 1.4;
	border-left: 3px solid transparent;
}

.scene3d-part + .scene3d-part {
	border-top: 1px solid color-mix(in srgb, var(--shadow-color) 55%, transparent);
}

.scene3d-part:hover {
	background-color: color-mix(in srgb, var(--block-color) 70%, transparent);
}

.scene3d-part[aria-pressed="true"] {
	border-left-color: var(--luv-ink-accent);
	background-color: color-mix(in srgb, var(--accent-color) 12%, transparent);
}

.scene3d-part strong {
	display: block;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.scene3d-part small {
	display: block;
	font-size: 0.6875rem;
	color: var(--luv-ink-secondary);
	overflow-wrap: anywhere;
}

.scene3d-paint {
	padding-inline: 0.3rem;
	border: 1px solid currentColor;
	font-style: normal;
	font-size: 0.6875rem;
}

.scene3d-paint[data-paint="红色"] {
	color: var(--danger-color);
}

.scene3d-paint[data-paint="蓝色"] {
	color: var(--luv-ink-pipe);
}

.scene3d-compact .scene3d-view {
	height: 15rem;
}

.scene3d-compact .scene3d-hint {
	display: none;
}

@container (min-width: 52rem) {
	.scene3d:not(.scene3d-compact) {
		grid-template-columns: minmax(0, 1fr) 19rem;
		grid-template-rows: auto auto;
	}

	.scene3d:not(.scene3d-compact) .scene3d-bar {
		grid-column: 1;
		border-bottom: none;
	}

	.scene3d:not(.scene3d-compact) .scene3d-parts {
		grid-column: 2;
		grid-row: 1 / span 2;
		max-height: none;
		height: 0;
		min-height: 100%;
		border-left: 1px solid var(--shadow-color);
	}
}
</style>
