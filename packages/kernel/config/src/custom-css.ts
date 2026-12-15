import { existsSync, readFileSync, statSync } from "node:fs";
import {
  type ColorScheme,
  isColorScheme,
  type PaneAdeConfig,
  PaneAdeError,
  type Theme,
} from "@pane-ade/core";
import type { DoctorFacts } from "@pane-ade/protocol";
import { BUNDLED_THEMES } from "./bundled-themes.gen.ts";

// NOTE: Generous on purpose: one theme file styles every pane, built-in and user-written, and the
// server already serves any file a local caller asks for. The cap only stops a wrong path.
const MAX_CSS_BYTES = 1024 * 1024;

/** A loaded theme: the css file, then the css files of user panes that extend the theme. */
interface LoadedTheme extends Theme {
  addons: string[];
}

// NOTE: The kernel cannot import the composition root's zod schema, so it re-checks the shape it reads.
function toLoadedTheme(value: unknown): LoadedTheme[] {
  if (typeof value !== "object" || value === null) return [];
  if (!("name" in value) || typeof value.name !== "string") return [];
  if (!("css" in value) || typeof value.css !== "string") return [];
  if (!("scheme" in value) || !isColorScheme(value.scheme)) return [];
  const raw = "addons" in value && Array.isArray(value.addons) ? value.addons : [];
  const addons = raw.filter((path): path is string => typeof path === "string");
  return [{ name: value.name, css: value.css, scheme: value.scheme, addons }];
}

function uiSection(config: PaneAdeConfig): Record<string, unknown> {
  const ui = config.sections.ui;
  return typeof ui === "object" && ui !== null ? Object.fromEntries(Object.entries(ui)) : {};
}

function themes(config: PaneAdeConfig): LoadedTheme[] {
  const raw = uiSection(config).themes;
  return Array.isArray(raw) ? raw.flatMap(toLoadedTheme) : [];
}

// @unit config.theme-for-scheme Pick the theme that styles a color scheme
// The config names a default per scheme (`defaultLight`, `defaultDark`); with
// none named, the first theme of that scheme wins. The loaded config has
// already checked that a named default exists.
function themeForScheme(config: PaneAdeConfig, scheme: ColorScheme): LoadedTheme | null {
  const ui = uiSection(config);
  const named = scheme === "light" ? ui.defaultLight : ui.defaultDark;
  const all = themes(config);
  return (
    all.find((theme) => theme.scheme === scheme && theme.name === named) ??
    all.find((theme) => theme.scheme === scheme) ??
    null
  );
}

// @unit config.theme-paths List every configured theme file, pane add-ons included
export function themePaths(config: PaneAdeConfig): string[] {
  return themes(config)
    .flatMap((theme) => [theme.css, ...theme.addons])
    .filter((path) => !path.startsWith(BUILT_IN_PREFIX));
}

// NOTE: A built-in theme is text the binary carries, so it has no file to watch or to stat.
const BUILT_IN_PREFIX = "built-in:";

/** The css of one path: a built-in theme's text, or a file's text, or null when it is missing. */
function themeSource(path: string): { text: string; mtime: number } | null {
  if (path.startsWith(BUILT_IN_PREFIX)) {
    const text = BUNDLED_THEMES[path.slice(BUILT_IN_PREFIX.length)];
    return text === undefined ? null : { text, mtime: 0 };
  }
  if (!existsSync(path)) return null;
  return { text: readFileSync(path, "utf8"), mtime: statSync(path).mtimeMs };
}

// @unit config.read-custom-css Read the theme file for a color scheme
// Absolute path already resolved at config load. Missing file is
// not an error — the client falls back to headless. Oversize files throw.
// A `themeName` that names a configured theme wins over the scheme's default,
// so a client can preview one; an unknown name falls back to the default.
// The css of user panes that extend the theme follows the theme's own, so a pane
// is styled under any theme it names. The 1MB cap covers the whole text.
export function readCustomCss(
  config: PaneAdeConfig,
  scheme: ColorScheme,
  themeName?: string | null,
): { css: string; mtime: number } | null {
  const named =
    typeof themeName === "string"
      ? themes(config).find((theme) => theme.name === themeName)
      : undefined;
  const theme = named ?? themeForScheme(config, scheme);
  if (!theme || themeSource(theme.css) === null) return null;
  let css = "";
  let mtime = 0;
  for (const path of [theme.css, ...theme.addons]) {
    const source = themeSource(path);
    if (source === null) continue;
    css += `${css === "" ? "" : "\n"}${source.text}`;
    mtime = Math.max(mtime, source.mtime);
    if (css.length > MAX_CSS_BYTES) throw new PaneAdeError(`theme css exceeds 1MB: ${theme.css}`);
  }
  return { css, mtime };
}

// @unit config.theme-report List every configured theme, which are active and whether their files exist
export function themeReport(config: PaneAdeConfig): DoctorFacts["themes"] {
  const active = new Set(
    (["light", "dark"] as const).flatMap((scheme) => themeForScheme(config, scheme)?.name ?? []),
  );
  return themes(config).map((theme) => ({
    name: theme.name,
    scheme: theme.scheme,
    css: theme.css,
    exists: themeSource(theme.css) !== null,
    addons: theme.addons,
    active: active.has(theme.name),
  }));
}

// @unit config.has-custom-css Check whether any theme file is currently available
export function hasCustomCss(config: PaneAdeConfig): boolean {
  return (["light", "dark"] as const).some((scheme) => {
    try {
      return readCustomCss(config, scheme) !== null;
    } catch {
      return false;
    }
  });
}
