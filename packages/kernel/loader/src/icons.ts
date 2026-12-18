import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PaneDescriptor } from "./discover.ts";
import { iconNamesInSource } from "./icon-names.ts";

const DEFINITION = /\[data-icon="([a-z0-9-]+)"\]/g;

/** The icon names a stylesheet defines: one `[data-icon="name"]` rule each. */
export function iconsDefinedIn(css: string): ReadonlySet<string> {
  return new Set([...css.matchAll(DEFINITION)].flatMap((match) => (match[1] ? [match[1]] : [])));
}

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(dir, name));
}

// @unit loader.undefined-icons Name the icons a pane uses that no theme draws
// An icon is pure css: a theme maps `data-icon="name"` to a mask image, and a name nothing defines
// draws a plain square. The names come from the pane's source (`<Icon name>` and `icon:`
// properties); a name is defined by a built-in theme or by the pane's own css or themes. A user's
// own theme may define more, so callers report this as advice and never refuse the pane.
export function undefinedIcons(
  descriptor: PaneDescriptor,
  builtin: ReadonlySet<string>,
): readonly string[] {
  const own = new Set<string>();
  const sheets = [descriptor.css, ...descriptor.themes.map((theme) => theme.css)];
  for (const sheet of sheets) {
    if (sheet === undefined || !existsSync(sheet)) continue;
    for (const name of iconsDefinedIn(readFileSync(sheet, "utf8"))) own.add(name);
  }
  const used = new Set<string>();
  for (const file of sourceFiles(join(descriptor.dir, "src"))) {
    for (const name of iconNamesInSource(readFileSync(file, "utf8"))) used.add(name);
  }
  return [...used].filter((name) => !builtin.has(name) && !own.has(name)).sort();
}

/** The sentence a load log line and a reload problem share. */
export function undefinedIconsMessage(names: readonly string[]): string {
  const list = names.map((name) => `"${name}"`).join(", ");
  return `icon ${list} ${names.length === 1 ? "is" : "are"} defined by no built-in theme and not by the pane's css, so it draws a square: pick a name from \`pane-ade ref icons\`, or define it in the pane's css with [data-icon="name"] { --icon: url("data:image/svg+xml,…"); }`;
}

/** The icon names every built-in theme defines, sorted: what `<Icon name>` may use as it is. */
export function builtinIconNames(themes: Readonly<Record<string, string>>): readonly string[] {
  const names = new Set<string>();
  for (const css of Object.values(themes)) {
    for (const name of iconsDefinedIn(css)) names.add(name);
  }
  return [...names].sort();
}
