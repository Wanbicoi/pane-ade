/**
 * Builds an example theme from a style's base stylesheet and one palette.
 *
 * The base holds the structure and the first `:root` block of its metrics; a
 * palette holds the colours as a `:root` block of its own, plus a `title:` and
 * a `scheme:` line in its leading comment. The theme is the base with the
 * palette's declarations appended to the base's `:root` and the base header's
 * `{{placeholders}}` filled in.
 */

const ROOT_BLOCK = /^:root\s*\{\n([\s\S]*?)^\}/m;
const DECLARATION = /^\s*(--[\w-]+):/gm;

interface PaletteMeta {
  readonly title: string;
  readonly scheme: "light" | "dark";
}

export function paletteMeta(palette: string): PaletteMeta {
  const title = /^\/\*\s*title:\s*(.+)$/m.exec(palette)?.[1]?.trim();
  const scheme = /^ \* scheme:\s*(light|dark)\s*$/m.exec(palette)?.[1];
  if (!title) throw new Error("palette has no `title:` line in its leading comment");
  if (scheme !== "light" && scheme !== "dark") {
    throw new Error("palette has no `scheme: light|dark` line in its leading comment");
  }
  return { title, scheme };
}

/**
 * The variables every palette sets and every style may read: six hues close to the
 * palette's ANSI colours, and the roles that say what each colour is for.
 */
export const PALETTE_VARIABLES: readonly string[] = [
  "--pane-ade-hue-red",
  "--pane-ade-hue-yellow",
  "--pane-ade-hue-green",
  "--pane-ade-hue-cyan",
  "--pane-ade-hue-blue",
  "--pane-ade-hue-magenta",
  "--pane-ade-color-bg",
  "--pane-ade-color-surface",
  "--pane-ade-color-raised",
  "--pane-ade-color-fg",
  "--pane-ade-color-fg-muted",
  "--pane-ade-color-border",
  "--pane-ade-color-accent",
  "--pane-ade-color-accent-fg",
  "--pane-ade-color-danger",
  "--pane-ade-color-warning",
  "--pane-ade-color-success",
  "--pane-ade-color-info",
  "--pane-ade-color-selection",
  "--pane-ade-color-focus-ring",
  "--pane-ade-color-shadow",
];

/** The hues and roles `palette`'s `:root` leaves unset. */
export function missingPaletteVariables(palette: string): string[] {
  const set = new Set(declared(ROOT_BLOCK.exec(palette)?.[1] ?? ""));
  return PALETTE_VARIABLES.filter((name) => !set.has(name));
}

function declared(block: string): string[] {
  return [...block.matchAll(DECLARATION)].map((match) => match[1] ?? "");
}

/**
 * NOTE: `base` with the declarations of `palette`'s `:root` appended to its own.
 * Throws when both declare one variable, so a colour cannot live in two places.
 */
export function applyPalette(base: string, palette: string): string {
  const baseRoot = ROOT_BLOCK.exec(base);
  const paletteRoot = ROOT_BLOCK.exec(palette);
  if (!baseRoot) throw new Error("base stylesheet has no :root block");
  if (!paletteRoot) throw new Error("palette has no :root block");
  const taken = new Set(declared(baseRoot[1] ?? ""));
  const clash = declared(paletteRoot[1] ?? "").find((name) => taken.has(name));
  if (clash) throw new Error(`${clash} is declared in both the base and the palette`);
  const merged = `${(baseRoot[1] ?? "").trimEnd()}\n\n${(paletteRoot[1] ?? "").trimEnd()}\n`;
  return base.replace(ROOT_BLOCK, () => `:root {\n${merged}}`);
}

/**
 * Splits a style's base at the end of its first `:root` block: the head (header comment
 * and `:root`) opens the theme, and the rest follows the shared base, so the style's own
 * `:where(:root)` defaults and global rules win over the shared ones.
 */
export function splitHead(base: string): { head: string; rest: string } {
  const root = ROOT_BLOCK.exec(base);
  if (!root) throw new Error("base stylesheet has no :root block");
  const end = root.index + root[0].length;
  return { head: base.slice(0, end), rest: base.slice(end).trim() };
}

export function fillPlaceholders(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`no value for placeholder {{${key}}}`);
    return value;
  });
}
