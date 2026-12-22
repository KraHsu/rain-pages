<script lang="ts">
import { untrack } from "svelte";
import { displayName } from "$lib/luv-ae";
import { WIRE_KINDS, layoutGraph, type GraphEdge, type GraphModel, type GraphNode, type WireKind } from "$lib/luv-ae-graph";

/** Widest classic scrollbar we expect. */
const SCROLLBAR_SLACK = 24;
/** `.bp-scroll` padding on both sides, its reserved scrollbar gutter and borders. */
const SHEET_INSET = 24 + SCROLLBAR_SLACK + 2;

export type GraphPick = { node: GraphNode } | { edge: GraphEdge; index: number } | null;

interface Props {
	model: GraphModel;
	label: string;
	/** Selected node id or edge index, owned by the parent. */
	pickedNode?: string;
	pickedEdge?: number;
	onpick: (pick: GraphPick) => void;
	onhover?: (node: GraphNode | null) => void;
	hint?: string;
}

let { model, label, pickedNode = "", pickedEdge = -1, onpick, onhover, hint = "" }: Props = $props();

let layout = $derived(layoutGraph(model));
let kinds = $derived(WIRE_KINDS.filter(k => layout.edges.some(e => e.kind === k.key)));

let filter = $state.raw<{ model: GraphModel; hidden: WireKind[] }>();
let hidden = $derived(filter?.model === model ? filter.hidden : []);
let hoverNode = $state("");
let hoverEdge = $state(-1);
/**
 * Width is read from the outer, non-scrolling wrapper. Measuring the scroll box itself fed its own
 * scrollbar back into the zoom: bar appears → narrower → smaller sheet → bar gone → wider → …
 */
let measured = $state(0);
let viewport = $state(0);

// The page scrollbar can toggle the same way, so a change within one scrollbar width may only shrink.
$effect(() => {
	const width = measured;
	if (!width) return;
	const settled = untrack(() => viewport);
	if (width < settled || width - settled > SCROLLBAR_SLACK) viewport = width;
});
let manualZoom = $state(0);
let scroller = $state<HTMLDivElement>();

// Keep the return labels tappable on phones, where the sheet already scrolls horizontally.
let minFit = $derived(viewport < 800 && layout.edges.some(e => e.bend) ? 0.8 : 0.56);
let fitZoom = $derived(viewport ? Math.min(1, Math.max(minFit, (viewport - SHEET_INSET) / layout.w)) : 1);
let zoom = $derived(manualZoom || fitZoom);

function stepZoom(factor: number) {
	manualZoom = Math.min(1.6, Math.max(0.4, Math.round(zoom * factor * 100) / 100));
}

// Hover wins over the selection so that sweeping the pointer previews other paths.
let focusNode = $derived(hoverNode || (hoverEdge < 0 ? pickedNode : ""));
let focusEdge = $derived(hoverEdge >= 0 ? hoverEdge : hoverNode ? -1 : pickedEdge);
let active = $derived(Boolean(focusNode) || focusEdge >= 0);

let visibleEdges = $derived(layout.edges.filter(e => !hidden.includes(e.kind)));
let litEdges = $derived(visibleEdges.filter(e => e.index === focusEdge || (focusNode !== "" && (e.src === focusNode || e.dst === focusNode))));
let litNodes = $derived(new Set(litEdges.flatMap(e => [e.src, e.dst]).concat(focusNode ? [focusNode] : [])));
const isSplitWire = (e: (typeof layout.edges)[number]) => e.src === "interface" && e.kind === "item" && Boolean(e.label);
let labelled = $derived.by(() => {
	if (focusEdge >= 0) return litEdges.filter(e => e.label && !e.bend);
	if (focusNode) return litEdges.filter(isSplitWire);
	return visibleEdges.filter(isSplitWire);
});
let pickedKind = $derived(layout.edges.find(e => e.index === pickedEdge)?.kind);

function toggleKind(kind: WireKind) {
	if (pickedKind === kind) onpick(null);
	filter = { model, hidden: hidden.includes(kind) ? hidden.filter(k => k !== kind) : [...hidden, kind] };
}

// An inspector selection can come from the list of connections even if its kind was hidden.
$effect(() => {
	const kind = pickedKind;
	if (kind && hidden.includes(kind)) filter = { model, hidden: hidden.filter(k => k !== kind) };
});

function pickNode(node: GraphNode) {
	if (node.id === pickedNode && node.url) window.location.hash = node.url;
	else onpick({ node });
}

function pickEdge(edge: (typeof layout.edges)[number]) {
	onpick(edge.index === pickedEdge ? null : { edge, index: edge.index });
}

function enterNode(node: GraphNode | null) {
	hoverNode = node?.id ?? "";
	onhover?.(node);
}

// Mouse drag pans the sheet; touch keeps native scrolling.
let drag: { x: number; y: number; left: number; top: number } | undefined;
function startDrag(event: PointerEvent) {
	if (event.pointerType !== "mouse" || event.button !== 0 || !scroller) return;
	if ((event.target as Element).closest("button, a, .bp-hit")) return;
	drag = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
	scroller.setPointerCapture(event.pointerId);
}
function moveDrag(event: PointerEvent) {
	if (!drag || !scroller) return;
	scroller.scrollLeft = drag.left - (event.clientX - drag.x);
	scroller.scrollTop = drag.top - (event.clientY - drag.y);
}
function endDrag() {
	drag = undefined;
}
</script>

<div class="flex flex-col min-w-0" bind:clientWidth={measured}>
	<div class="px-3 py-2 border-b border-shadow flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-mono">
		<fieldset class="flex flex-wrap items-center gap-1.5" aria-label="按连线类型筛选">
			{#each kinds as k (k.key)}
				<button type="button" class="bp-key" data-kind={k.key} aria-pressed={!hidden.includes(k.key)} onclick={() => toggleKind(k.key)}>
					<span class="bp-key-line" aria-hidden="true"></span>
					{k.label}
				</button>
			{/each}
		</fieldset>
		<span class="grow"></span>
		<span class="text-secondary">{layout.nodes.length} 节点 · {layout.edges.length} 连线</span>
		<fieldset class="flex items-center" aria-label="缩放">
			<button type="button" class="bp-zoom" aria-label="缩小" onclick={() => stepZoom(1 / 1.2)}>−</button>
			<button type="button" class="bp-zoom min-w-12" title="适应宽度" onclick={() => (manualZoom = 0)}>{Math.round(zoom * 100)}%</button>
			<button type="button" class="bp-zoom" aria-label="放大" onclick={() => stepZoom(1.2)}>＋</button>
		</fieldset>
	</div>

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div bind:this={scroller} class="bp-scroll dot-paper" onpointerdown={startDrag} onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={endDrag}>
		<div class="bp-sizer" style:width={`${layout.w * zoom}px`} style:height={`${layout.h * zoom}px`}>
			<figure class="bp-sheet" class:bp-active={active} style:width={`${layout.w}px`} style:height={`${layout.h}px`} style:transform={`scale(${zoom})`} aria-label={label}>
				<svg class="bp-wires" width={layout.w} height={layout.h} viewBox={`0 0 ${layout.w} ${layout.h}`}>
					<title>{label}连线</title>
					{#each visibleEdges as e (e.index)}
						{#if e.kind === "pipe"}
							<path class="bp-crossing" d={e.d} />
						{/if}
						<g class="bp-wire" data-kind={e.kind}>
							<path d={e.d} />
							{#each e.heads as head}
								<polygon points={head} />
							{/each}
						</g>
					{/each}
					{#each litEdges as e (e.index)}
						{#if e.kind === "pipe"}
							<path class="bp-crossing" d={e.d} />
						{/if}
						<g class="bp-wire bp-lit" data-kind={e.kind}>
							<path d={e.d} />
							{#each e.heads as head}
								<polygon points={head} />
							{/each}
						</g>
					{/each}
					{#each visibleEdges as e (e.index)}
						<!-- Opening the inspector can scroll another return under a stationary pointer. -->
						<path class="bp-hit" d={e.d} onpointermove={event => event.pointerType === "mouse" && (hoverEdge = e.index)} onpointerleave={() => (hoverEdge = -1)} onpointerup={() => pickEdge(e)}>
							{#if e.label}
								<title>{displayName(e.label)}</title>
							{/if}
						</path>
					{/each}
				</svg>

				{#each layout.nodes as n (n.id)}
					<button
						type="button"
						class="bp-node"
						class:bp-bar={(n.span ?? 1) > 1}
						class:bp-on={litNodes.has(n.id)}
						data-role={n.role}
						class:bp-subnet={n.id === "subnet"}
						data-lane={n.lane}
						aria-pressed={n.id === pickedNode}
						title={[displayName(n.title), displayName(n.sub), n.extra ? displayName(n.extra) : ""].filter(Boolean).join(" · ")}
						style:left={`${n.x}px`}
						style:top={`${n.y}px`}
						style:width={`${n.w}px`}
						style:height={`${n.h}px`}
						onclick={() => pickNode(n)}
						onpointerenter={e => e.pointerType === "mouse" && enterNode(n)}
						onpointerleave={() => enterNode(null)}
						onfocus={() => enterNode(n)}
						onblur={() => enterNode(null)}
					>
						<strong>{displayName(n.title)}</strong>
						<small>{displayName(n.sub)}</small>
						{#if n.extra}
							<code>{displayName(n.extra)}</code>
						{/if}
					</button>
				{/each}

				{#each visibleEdges as e (e.index)}
					{#if e.bend}
						<button
							type="button"
							class="bp-return"
							class:bp-on={litEdges.includes(e)}
							data-kind={e.kind}
							aria-pressed={e.index === pickedEdge}
							aria-label={`${displayName(e.label)} · 同机回流`}
							title={displayName(e.detail)}
							style:left={`${e.bend.x}px`}
							style:top={`${e.bend.y}px`}
							style:width={`${e.bend.w}px`}
							style:height={`${e.bend.h}px`}
							onclick={() => pickEdge(e)}
							onpointermove={event => event.pointerType === "mouse" && (hoverEdge = e.index)}
							onpointerleave={() => (hoverEdge = -1)}
						>
							{displayName(e.label)}
						</button>
					{/if}
				{/each}

				{#each labelled as e (e.index)}
					<span class="bp-label" data-kind={e.kind} data-split={isSplitWire(e) ? "true" : undefined} style:left={`${e.lx}px`} style:top={`${e.ly}px`} style:--label-x={e.lx < 120 ? "0%" : layout.w - e.lx < 120 ? "-100%" : "-50%"}>{displayName(e.label)}</span>
				{/each}
			</figure>
		</div>
	</div>

	{#if hint}
		<p class="px-3 py-2 border-t border-shadow text-xs text-secondary leading-relaxed">{hint}</p>
	{/if}
</div>
