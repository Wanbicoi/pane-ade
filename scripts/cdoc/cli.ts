#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { coverage } from "./coverage";
import { type Participant, scan } from "./scan";
import { renderTree } from "./tree";

const USAGE = `cdoc: @unit / @call annotations

  bun scripts/cdoc/cli.ts check                      validate, exit 1 on problems
  bun scripts/cdoc/cli.ts list [--tag <tag>]         list units
  bun scripts/cdoc/cli.ts coverage [--prefix <p>]    exported functions and public methods without a @unit
  bun scripts/cdoc/cli.ts tree <unit> [--depth <n>]  print the call tree (default depth 20)
`;

const root = join(import.meta.dir, "../..");
const config: { participants: Participant[] } = JSON.parse(
  readFileSync(join(root, "cdoc.json"), "utf8"),
);
const [command, ...rest] = process.argv.slice(2);

function option(name: string): string | undefined {
  const at = rest.indexOf(`--${name}`);
  return at < 0 ? undefined : rest[at + 1];
}

const { units, problems } = scan(root, config.participants);

if (command === "check") {
  for (const p of problems) console.error(`${p.file}:${p.line}: ${p.message}`);
  if (problems.length > 0) process.exit(1);
  console.log(`cdoc: ${units.size} units ok`);
} else if (command === "list") {
  const tag = option("tag");
  for (const unit of units.values()) {
    if (tag && !unit.tags.includes(tag)) continue;
    const tags = unit.tags.map((t) => ` #${t}`).join("");
    console.log(`${unit.id}  ${unit.description}${tags}  (${unit.file}:${unit.line})`);
  }
} else if (command === "coverage") {
  const only = option("prefix");
  for (const row of coverage(root, config.participants)) {
    if (only && row.prefix !== only) continue;
    console.log(`${row.prefix}: ${row.annotated} annotated, ${row.gaps.length} missing`);
    if (only || rest.includes("--list"))
      for (const g of row.gaps) console.log(`  ${g.file}:${g.line} ${g.name}`);
  }
} else if (command === "tree" && rest[0]) {
  try {
    console.log(renderTree(units, rest[0], Number(option("depth") ?? 20)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
} else {
  console.log(USAGE);
  process.exit(command ? 1 : 0);
}
