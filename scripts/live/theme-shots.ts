#!/usr/bin/env bun
/*
 * Screenshots the page a `playwright-cli` browser has open once per theme.
 *
 * Open the app and reach the state to show (the `ui` skill), then run
 * `bun run shots:themes <out-dir> --session <name>`. `--session` names the
 * worktree's `playwright-cli` browser. For three stylesheets under `docs/gen/themes`
 * (every one with `--all`) the script swaps the app's custom CSS for that file and writes `<out-dir>/<theme>.png`,
 * so a new slot or state shows in each theme without editing the user's config.
 * The browser keeps the last theme afterwards; reload the page to get the configured one.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const THEMES = join(ROOT, "docs", "gen", "themes");
const CUSTOM_CSS_ID = "pane-ade-custom-css";

/** One light, one dark and one TUI theme cover most looks; `--all` shoots every example theme. */
const DEFAULT_THEMES = [
  "minimal/shadcn-neutral-light",
  "minimal/shadcn-neutral-dark",
  "tui/rose-pine-dawn",
];

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { all: { type: "boolean" }, session: { type: "string" } },
  allowPositionals: true,
});
const out = positionals[0];
if (!out) {
  console.error(
    "usage: bun run shots:themes <out-dir> [--session <name>] [--all]   (a playwright-cli browser must be open)",
  );
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const sessionArgs = values.session === undefined ? [] : [`-s=${values.session}`];

async function cli(args: string[]): Promise<string> {
  const proc = Bun.spawn(["playwright-cli", ...sessionArgs, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`playwright-cli ${args[0]} failed: ${stderr || stdout}`);
  return stdout;
}

// A theme is larger than one process argument may be, so it goes to the page in chunks:
// the first call swaps in an empty style element, the rest append to it.
const CHUNK = 64 * 1024;

// NOTE: The custom CSS link would keep styling the page under the injected theme.
const clearTheme = `() => {
    document.getElementById(${JSON.stringify(CUSTOM_CSS_ID)})?.remove();
    document.getElementById("theme-shot")?.remove();
    const style = document.createElement("style");
    style.id = "theme-shot";
    document.head.appendChild(style);
    return "ok";
  }`;

function appendTheme(chunk: string): string {
  return `() => {
    document.getElementById("theme-shot").textContent += ${JSON.stringify(chunk)};
    return document.fonts.ready.then(() => "ok");
  }`;
}

async function swapTheme(css: string): Promise<void> {
  await cli(["eval", clearTheme]);
  for (let at = 0; at < css.length; at += CHUNK) {
    await cli(["eval", appendTheme(css.slice(at, at + CHUNK))]);
  }
}

const themeId = (file: string): string => relative(THEMES, file).replace(/\.css$/, "");
const files = walkFiles(THEMES, (name) => name.endsWith(".css"))
  .filter((file) => values.all === true || DEFAULT_THEMES.includes(themeId(file)))
  .sort();
for (const file of files) {
  const name = `${basename(dirname(file))}-${basename(file, ".css")}`;
  await swapTheme(readFileSync(file, "utf8"));
  const target = join(out, `${name}.png`);
  await cli(["screenshot", `--filename=${target}`]);
  console.log(`${relative(ROOT, file)} -> ${target}`);
}
