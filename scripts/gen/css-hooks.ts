#!/usr/bin/env bun
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { z } from "zod";
import { formatWithBiome } from "../lib/format.ts";
import { walkFiles } from "../lib/fs.ts";

/*
 * Generates docs/gen/css-hooks/ (gitignored): the markup the shell really renders, as slot-only
 * HTML trees, for custom CSS authors.
 *
 * The client package renders every scenario (shell states plus each pane's
 * `css-hooks` fixtures) to static markup (`packages/apps/client/css-hooks`),
 * and this script writes the trees. The slot names are the stable styling
 * contract, so the gate fails when a slot in the
 * source never appears in any scenario: adding a slot means documenting it.
 */
const ROOT = join(import.meta.dir, "../..");
const OUT = join(ROOT, "docs", "gen", "css-hooks");
const CLIENT = join(ROOT, "packages", "apps", "client");
const SLOT = /data-pane-ade-slot=(?:"([a-z0-9-]+)"|\{`?"?([a-z0-9-]+)"?`?\})/g;
const VARIABLE = /--pane-ade-[a-z0-9-]+/g;
// The binary carries the pages (`pane-ade ref css-hooks [page]`), so they match the installed version.
// The module is generated and git-ignored: `bun run fix` (and the binary build) writes it.
const BUNDLE = join(ROOT, "packages", "apps", "cli", "bin", "css-hooks.gen.ts");

const renderedSchema = z.object({
  section: z.enum(["layout", "entries", "panes", "shared"]),
  name: z.string().nullable(),
  title: z.string(),
  about: z.string().nullable(),
  html: z.string(),
  slots: z.array(z.string()),
});

type Rendered = z.infer<typeof renderedSchema>;

function walk(dir: string): string[] {
  return walkFiles(dir, (name) => /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name));
}

const sourceSlots = new Set<string>();
const variables = new Map<string, Set<string>>();
for (const file of walk(join(ROOT, "packages"))) {
  if (file.includes(`${sep}css-hooks${sep}`) || file.endsWith("css-hooks.tsx") || file === BUNDLE) {
    continue;
  }
  const source = readFileSync(file, "utf8");
  if (file.endsWith(".tsx")) {
    for (const match of source.matchAll(SLOT)) {
      const name = match[1] ?? match[2];
      if (name) sourceSlots.add(name);
    }
  }
  for (const match of source.matchAll(VARIABLE)) {
    const files = variables.get(match[0]) ?? new Set<string>();
    files.add(relative(ROOT, file).split(sep).join("/"));
    variables.set(match[0], files);
  }
}

function render(): Rendered[] {
  const proc = Bun.spawnSync({
    cmd: ["bun", "css-hooks/render.tsx"],
    cwd: CLIENT,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    console.error(proc.stderr.toString());
    throw new Error("[css-hooks] rendering the scenarios failed");
  }
  return z.array(renderedSchema).parse(JSON.parse(proc.stdout.toString()));
}

const rendered = render();
const documented = new Set(rendered.flatMap((scenario) => scenario.slots));
const missing = [...sourceSlots].filter((slot) => !documented.has(slot)).sort();

const slug = (name: string): string => name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

function scenario(entry: Rendered, level: number): string {
  const heading = `${"#".repeat(level)} ${entry.title}`;
  const about = entry.about ? `\n\n${entry.about}` : "";
  return `${heading}${about}\n\n\`\`\`html\n${entry.html}\n\`\`\``;
}

/** Group scenarios by `name`, keeping first-seen order. */
function byName(entries: Rendered[]): Map<string, Rendered[]> {
  const groups = new Map<string, Rendered[]>();
  for (const entry of entries) {
    const key = entry.name ?? "";
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return groups;
}

const files = new Map<string, string>();
const pages = new Map<string, string>(); // slot -> pages that show it

function note(entries: Rendered[], page: string): void {
  for (const entry of entries) {
    for (const slot of entry.slots) {
      const where = pages.get(slot);
      if (!where) pages.set(slot, page);
      else if (!where.split(", ").includes(page)) pages.set(slot, `${where}, ${page}`);
    }
  }
}

const layout = rendered.filter((entry) => entry.section === "layout");
files.set(
  "layout.md",
  `# Layout

The shell around the panes: the loading screen, top bar, splits, the dock,
floating windows, pane chrome and the keymap overlay. Pane bodies and bar
entries print as \`…\`; they are documented on their own pages.

${layout.map((entry) => scenario(entry, 2)).join("\n\n")}
`,
);
note(layout, "[layout](./layout.md)");

const entries = rendered.filter((entry) => entry.section === "entries");
files.set(
  "entries.md",
  `# Bar entries

Bar entries, each inside its \`bar-entry\` wrapper (\`data-entry\` is the entry
id, \`data-id\` the instance id). An entry with nothing to show renders no
markup. Panes contribute entries of their own; those are listed here too.

${[...byName(entries)]
  .map(
    ([name, entries]) => `## ${name}\n\n${entries.map((entry) => scenario(entry, 3)).join("\n\n")}`,
  )
  .join("\n\n")}
`,
);
note(entries, "[entries](./entries.md)");

const panes = rendered.filter((entry) => entry.section === "panes");
const paneLinks: string[] = [];
for (const [name, entries] of byName(panes)) {
  const file = `panes/${slug(name)}.md`;
  paneLinks.push(`- [${name}](./${file})`);
  files.set(
    file,
    `# ${name} pane

The pane body, as rendered inside \`pane-body\` (the surrounding chrome is on the
[layout](../layout.md) page).

${entries.map((entry) => scenario(entry, 2)).join("\n\n")}
`,
  );
  note(entries, `[${name}](./${file})`);
}

const shared = rendered.filter((entry) => entry.section === "shared");
files.set(
  "shared.md",
  `# Shared primitives

Building blocks several panes and bar entries use. Their slots keep the same
meaning everywhere; \`data-variant\` and \`data-size\` select the look.

${[...byName(shared)]
  .map(
    ([name, entries]) => `## ${name}\n\n${entries.map((entry) => scenario(entry, 3)).join("\n\n")}`,
  )
  .join("\n\n")}
`,
);
note(shared, "[shared](./shared.md)");

const index = [...pages.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([slot, where]) => `| \`${slot}\` | ${where} |`)
  .join("\n");

const variableRows = [...variables.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(
    ([name, where]) =>
      `| \`${name}\` | ${[...where]
        .sort()
        .map((file) => `\`${file}\``)
        .join(", ")} |`,
  )
  .join("\n");

files.set(
  "README.md",
  `# CSS hooks

Generated by \`bun run docs:css-hooks\`. Do not edit.

pane-ade ships a headless shell: all visuals come from a custom CSS file. For a complete
theme, see the built-in \`tui/rose-pine-dawn\` (\`pane-ade ref themes <dir>\` copies it out).
Custom CSS styles pane-ade through attributes, never class names. Every part of the
shell carries \`data-pane-ade-slot="<name>"\`; select on it:

\`\`\`css
[data-pane-ade-slot="topbar"] {
  background: #1f1d2e;
}
\`\`\`

The pages below show the markup pane-ade really renders, reduced to the elements that
carry a slot, with their \`data-*\` attributes. Everything else (tags without a
slot, class names, inline styles) is omitted and not part of the contract. The
slot names are stable: a rename or removal is a reviewed change to these files.
State attributes accompany many slots and keep their unprefixed names; read them
on the slot you are styling. An on/off state with an ARIA meaning uses the ARIA
attribute: \`aria-current="true"\` for the current row, tab or pane,
\`aria-selected\` for a selected tab or tree row, \`aria-expanded\` and
\`aria-pressed\` on the control that opens or toggles. \`data-state\` holds one
value per slot (busy, error, open, …), and \`data-variant\` and \`data-size\` pick a
look. A state with no ARIA meaning (a drag over a drop target) is a \`data-*\` flag.

A pane a user writes can set its own slots the same way. Prefix them with the
pane id so they cannot collide with these.

## Pages

- [Layout](./layout.md): loading screen, shell, splits, the dock, floating windows, pane chrome
- [Bar entries](./entries.md): entries in a bar
- Panes, one page per pane type:
${paneLinks.map((link) => `  ${link}`).join("\n")}
- [Shared primitives](./shared.md): button, badge, card, menus, error boundaries

## CSS variables

Set these on \`:root\` in your stylesheet; pane-ade reads them for fonts, the editor,
rendered Markdown and the terminal palette.

| Variable | Set or read in |
| --- | --- |
${variableRows}

## Slot index

| Slot | Shown on |
| --- | --- |
${index}
`,
);

/** The pages keyed as `pane-ade ref css-hooks <page>` takes them: `README`, `layout`, `panes/terminal`. */
function bundleModule(pages: ReadonlyMap<string, string>): string {
  const entries = [...pages]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([name, text]) => `  ${JSON.stringify(name.replace(/\.md$/, ""))}: ${JSON.stringify(text)},`,
    );
  return `// Generated by scripts/gen/css-hooks.ts; do not edit.\nexport const CSS_HOOK_PAGES: Readonly<Record<string, string>> = {\n${entries.join("\n")}\n};\n`;
}

const output = new Map<string, string>();
for (const [name, source] of files) output.set(name, formatWithBiome(join(OUT, name), source));

const summary = `${sourceSlots.size} slots, ${rendered.length} scenarios, ${variables.size} variables`;

if (process.argv.includes("--check")) {
  if (missing.length > 0) {
    console.error(`[css-hooks] slots no scenario renders: ${missing.join(", ")}`);
    process.exit(1);
  }
  console.log(`[css-hooks] every slot has a scenario (${summary})`);
} else {
  rmSync(OUT, { recursive: true, force: true });
  for (const [name, text] of output) {
    mkdirSync(dirname(join(OUT, name)), { recursive: true });
    writeFileSync(join(OUT, name), text);
  }
  writeFileSync(BUNDLE, bundleModule(output));
  console.log(`[css-hooks] wrote docs/gen/css-hooks/ (${summary})`);
  if (missing.length > 0) {
    console.error(
      `[css-hooks] ${missing.length} slots no scenario renders yet (the gate fails on these): ${missing.join(", ")}`,
    );
  }
}
