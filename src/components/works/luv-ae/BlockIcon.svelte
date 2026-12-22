<script lang="ts">
import { textureLayers, textureUrl } from "$lib/luv-ae-3d";

let { tex, size = 24, tint }: { tex: string; size?: number; tint?: string } = $props();
/** CSS paints the first background on top. */
let url = $derived(
	textureLayers(tex)
		.map(layer => `url("${textureUrl(layer.name)}")`)
		.reverse()
		.join(", ")
);
</script>

<span class="block-icon" class:block-icon-tinted={tint} style:--icon={url} style:--icon-size={`${size}px`} style:--icon-tint={tint} aria-hidden="true"></span>

<style>
.block-icon {
	display: inline-block;
	flex: none;
	width: var(--icon-size);
	height: var(--icon-size);
	background-image: var(--icon);
	background-size: 100% 100%;
	image-rendering: pixelated;
	/* Several AE textures are white outlines that vanish on Latte's background. */
	filter: drop-shadow(0 0 1px var(--luv-ink-secondary));
}

.block-icon-tinted {
	background-color: var(--icon-tint);
	background-blend-mode: multiply;
	mask-image: var(--icon);
	mask-size: 100% 100%;
}
</style>
