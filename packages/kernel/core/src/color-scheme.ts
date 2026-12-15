import { z } from "zod";

export const COLOR_SCHEMES = ["light", "dark"] as const;

export const COLOR_SCHEME_MODES = ["system", ...COLOR_SCHEMES] as const;

export type ColorScheme = (typeof COLOR_SCHEMES)[number];
export type ColorSchemeMode = (typeof COLOR_SCHEME_MODES)[number];

export const themeSchema = z.strictObject({
  name: z.string("must be a string").min(1, "must not be empty").max(64),
  css: z.string("must be a string").min(1, "must not be empty").max(1024),
  scheme: z.enum(COLOR_SCHEMES, 'must be "light" or "dark"'),
});

/** A theme. `css` is a path: relative to its owner's folder in a manifest, absolute once loaded. */
export type Theme = z.infer<typeof themeSchema>;

export function isColorScheme(value: unknown): value is ColorScheme {
  return COLOR_SCHEMES.some((scheme) => scheme === value);
}

export function isColorSchemeMode(value: unknown): value is ColorSchemeMode {
  return COLOR_SCHEME_MODES.some((mode) => mode === value);
}

/** The mode a ui config section asks for; anything unrecognised follows the system. */
export function colorSchemeModeOf(ui: unknown): ColorSchemeMode {
  const mode = typeof ui === "object" && ui !== null && "colorScheme" in ui ? ui.colorScheme : null;
  return isColorSchemeMode(mode) ? mode : "system";
}

export function resolveColorScheme(mode: ColorSchemeMode, systemDark: boolean): ColorScheme {
  if (mode === "system") return systemDark ? "dark" : "light";
  return mode;
}

export function themeNamesOf(ui: unknown): string[] {
  const themes = typeof ui === "object" && ui !== null && "themes" in ui ? ui.themes : null;
  if (!Array.isArray(themes)) return [];
  return themes.flatMap((theme: unknown) =>
    typeof theme === "object" && theme !== null && "name" in theme && typeof theme.name === "string"
      ? [theme.name]
      : [],
  );
}

/**
 * The theme to preview after `current`: the first one when nothing is previewed, and null (back
 * to the configured theme) after the last. A `current` that is no longer listed starts over.
 */
export function nextThemePreview(names: readonly string[], current: string | null): string | null {
  if (current === null) return names[0] ?? null;
  const index = names.indexOf(current);
  return index < 0 ? (names[0] ?? null) : (names[index + 1] ?? null);
}

export function nextColorSchemeMode(mode: ColorSchemeMode): ColorSchemeMode {
  const index = COLOR_SCHEME_MODES.indexOf(mode);
  return COLOR_SCHEME_MODES[(index + 1) % COLOR_SCHEME_MODES.length] ?? "system";
}
