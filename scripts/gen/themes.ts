#!/usr/bin/env bun
/**
 * Generates every example theme under docs/gen/themes/.
 *
 * Sources live in scripts/gen/themes/:
 * - `palettes/<name>.css`: the colours, as shared roles and hues.
 * - `shared/`: the shared base, a plain look that paints every slot from the roles.
 * - `styles/<style>/`: a style's `base.css` (its header and `:root`) and the rules
 *   where it differs from the shared base.
 * The shared base and each style are split into the pages of docs/gen/css-hooks
 * (`base`, `icons`, `shared`, `layout`, `entries`, `panes/<pane>`). A theme is the
 * style's base with the palette's `:root`, then every shared page, then every page of
 * the style, so a style's rule wins over the shared rule it overrides.
 * Every style takes every palette: each pair yields docs/gen/themes/<style>/<name>.css,
 * so a new style or palette is a new file and no change here. Nothing under
 * docs/gen/themes/ is hand-written.
 * The shared base is wrapped in `@layer pane-ade.shared`, so a style's rule wins over a
 * shared rule whatever their specificities, as any theme rule wins over the app's layout.
 * `--check` fails instead of writing when a theme is stale or has no source; without it, an
 * output whose style or palette is gone is removed.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import {
  applyPalette,
  fillPlaceholders,
  missingPaletteVariables,
  paletteMeta,
  splitHead,
} from "./themes-derive.ts";

const ROOT = join(import.meta.dir, "../..");
const STYLES = join(import.meta.dir, "themes", "styles");
const PALETTES = join(import.meta.dir, "themes", "palettes");
const SHARED = join(import.meta.dir, "themes", "shared");
const OUTPUT = join(ROOT, "docs", "gen", "themes");
const LINK = join(ROOT, "docs", "examples", "themes");
const CHECK = process.argv.includes("--check");

function directories(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function cssNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".css"))
    .map((file) => file.slice(0, -".css".length))
    .sort();
}

const PAGE_ORDER = ["base", "icons", "shared", "layout", "entries"];

/** The page files of a shared or style directory, in cascade order. */
function pages(dir: string): string[] {
  const top = PAGE_ORDER.map((page) => `${page}.css`).filter((file) => existsSync(join(dir, file)));
  const unknown = cssNames(dir).filter((page) => !PAGE_ORDER.includes(page));
  if (unknown.length > 0) {
    throw new Error(`${relative(ROOT, dir)}: unknown page(s) ${unknown.join(", ")}`);
  }
  const panes = existsSync(join(dir, "panes"))
    ? cssNames(join(dir, "panes")).map((pane) => `panes/${pane}.css`)
    : [];
  return [...top, ...panes];
}

function section(dir: string, file: string, text?: string): string {
  const source = relative(ROOT, join(dir, file));
  const body = (text ?? readFileSync(join(dir, file), "utf8")).trim();
  return `/* ${source} ${"=".repeat(Math.max(4, 76 - source.length))} */\n\n${body}`;
}

function build(style: string, name: string): string {
  const styleDir = join(STYLES, style);
  const base = readFileSync(join(styleDir, "base.css"), "utf8");
  const palette = readFileSync(join(PALETTES, `${name}.css`), "utf8");
  const missing = missingPaletteVariables(palette);
  if (missing.length > 0)
    throw new Error(`palettes/${name}.css leaves unset: ${missing.join(", ")}`);
  const { title, scheme } = paletteMeta(palette);
  const filled = fillPlaceholders(applyPalette(base, palette), {
    title,
    scheme,
    name,
    palette: relative(ROOT, join(PALETTES, `${name}.css`)),
    css: relative(ROOT, join(OUTPUT, style, `${name}.css`)),
  });
  const { head, rest } = splitHead(filled);
  const shared = pages(SHARED).map((file) => section(SHARED, file));
  const sharedLayer = `/* The shared base sits in the pane-ade.shared layer, above the app's structure layer:
 * the style's rules below stay outside every layer, so they win whatever their specificity. */
@layer pane-ade.shared {\n${shared.join("\n\n")}\n}`;
  const own = pages(styleDir)
    .filter((file) => file !== "base.css")
    .map((file) => section(styleDir, file));
  const styleBase = rest !== "" ? [section(styleDir, "base.css", rest)] : [];
  return `${[head, sharedLayer, ...styleBase, ...own].join("\n\n")}\n`;
}

const failures: string[] = [];
const expected = new Set<string>();

for (const style of directories(STYLES)) {
  for (const name of cssNames(PALETTES)) {
    const out = join(OUTPUT, style, `${name}.css`);
    expected.add(out);
    const css = build(style, name);
    const label = relative(ROOT, out);
    if (CHECK) {
      if (!existsSync(out) || readFileSync(out, "utf8") !== css) {
        failures.push(`${label} is stale; run \`bun run fix\``);
      }
    } else {
      mkdirSync(join(OUTPUT, style), { recursive: true });
      writeFileSync(out, css);
      console.log(label);
    }
  }
}

for (const style of existsSync(OUTPUT) ? directories(OUTPUT) : []) {
  for (const name of cssNames(join(OUTPUT, style))) {
    const out = join(OUTPUT, style, `${name}.css`);
    if (expected.has(out)) continue;
    if (CHECK) {
      failures.push(`${relative(ROOT, out)} has no style or palette under scripts/gen/themes/`);
    } else {
      // A removed style or palette leaves its output behind; it is generated, so it goes too.
      rmSync(out);
      console.log(`removed ${relative(ROOT, out)}`);
    }
  }
  if (!CHECK && readdirSync(join(OUTPUT, style)).length === 0)
    rmSync(join(OUTPUT, style), { recursive: true });
}

// The binary carries every generated theme, so the config can name one as `built-in:<style>/<name>`.
// The module is generated and git-ignored: `bun run fix` (and the binary build) writes it.
const BUNDLE = join(ROOT, "packages", "kernel", "config", "src", "bundled-themes.gen.ts");
if (!CHECK) {
  const outputs = [...expected].sort();
  const imports = outputs.map((out, index) => {
    const from = relative(dirname(BUNDLE), out).split(sep).join("/");
    return `import theme${index} from "${from.startsWith(".") ? from : `./${from}`}" with { type: "text" };`;
  });
  const entries = outputs.map(
    (out, index) => `  "${basename(dirname(out))}/${basename(out, ".css")}": theme${index},`,
  );
  writeFileSync(
    BUNDLE,
    `/// <reference path="./text-modules.d.ts" />\n// Generated by scripts/gen/themes.ts; do not edit.\n${imports.join("\n")}\n\nexport const BUNDLED_THEMES: Readonly<Record<string, string>> = {\n${entries.join("\n")}\n};\n`,
  );
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}

// NOTE: The example config says `./themes/...`, relative to docs/examples/, so a symlink there
// (gitignored) reaches the generated themes; a real user config symlinking to it keeps working.
if (!CHECK) {
  const present = (() => {
    try {
      return lstatSync(LINK);
    } catch {
      return null;
    }
  })();
  // A junction on Windows needs no symlink privilege, and wants an absolute target.
  if (!present) {
    if (process.platform === "win32") symlinkSync(OUTPUT, LINK, "junction");
    else symlinkSync(join("..", "gen", "themes"), LINK);
  }
}
