#!/usr/bin/env bun
/**
 * The one generate command (`bun run fix`): every generator, then the formatter.
 * The order matters: icons rewrite blocks inside the theme css that themes writes,
 * and the formatter comes after every tracked output so it sees them all; the
 * themes then run once more, from the theme sources as the formatter left them.
 * `--untracked` runs only the generators whose output is gitignored (`docs/gen/`);
 * `prepare` uses it so `bun install` never rewrites a tracked file.
 */
import { runCommand } from "../lib/process.ts";

const untrackedOnly = process.argv.includes("--untracked");

interface Generator {
  readonly name: string;
  readonly command: readonly string[];
  /** True when the output is committed, so `--untracked` skips it. */
  readonly tracked: boolean;
}

const generator = (name: string, tracked: boolean): Generator => ({
  name,
  command: ["bun", `scripts/gen/${name}.ts`],
  tracked,
});

const STEPS: readonly Generator[] = [
  generator("themes", false),
  generator("icons", true),
  generator("css-hooks", false),
  generator("config-docs", false),
  generator("behavior-tree", false),
  generator("registry", true),
  generator("pane-api", true),
  generator("db", true),
  { name: "format", command: ["bunx", "biome", "check", "--write", "."], tracked: true },
  // The formatter may rewrite the theme sources (scripts/gen/themes), so the themes are
  // built again from what it left.
  generator("themes", false),
];

for (const step of STEPS) {
  if (untrackedOnly && step.tracked) continue;
  console.log(`gen: ${step.name}`);
  await runCommand(step.command);
}
