import thoughtLite from "./thought-lite";
import latte from "./catppuccin/latte";
import frappe from "./catppuccin/frappe";
import macchiato from "./catppuccin/macchiato";
import mocha from "./catppuccin/mocha";
import type { ThemeDefinition } from "./types";

/** Individually selectable official palettes. */
export const catppuccinVariants = {
	"catppuccin-latte": { scheme: "light", colors: latte },
	"catppuccin-frappe": { scheme: "dark", colors: frappe },
	"catppuccin-macchiato": { scheme: "dark", colors: macchiato },
	"catppuccin-mocha": { scheme: "dark", colors: mocha }
} as const;

/** Default Catppuccin pairing; individual variants can also be selected per scheme. */
export default {
	...thoughtLite,
	name: "catppuccin",
	colors: { light: latte, dark: mocha }
} satisfies ThemeDefinition;
