import type { ThemeOptions } from "./theme";

export interface SiteConfig {
	/** Public site origin (used for canonical URLs, OG tags, and sitemap) */
	site: string;
	/** Site title shown in header and document title */
	title: string;
	/** Interactive slogan shown on the homepage */
	prologue?: string;
	/** Site description for meta/OG tags */
	description: string;
	/** Visual theme configuration (defaults to Catppuccin Latte / Mocha) */
	theme?: ThemeOptions;
	/** Site author details */
	author: {
		name: string;
		email?: string;
		link?: string;
		blog?: string;
		github?: string;
	};
	/** Footer copyright metadata */
	copyright: {
		year: string;
		license: string;
		licenseUrl?: string;
	};
}

export default function defineSiteConfig(config: SiteConfig): SiteConfig {
	return config;
}
