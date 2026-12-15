#!/usr/bin/env bun
/**
 * Generates docs/gen/config.md (gitignored): every key of docs/examples/pane-ade.example.json
 * with the type, default and description its config schema gives it.
 *
 * The text is the `description` on each schema (`.meta({ description })`), so a
 * key is documented where it is validated. The script fails, without writing,
 * when the example uses a key no schema knows or one with no description.
 * `--check` runs the same validation and writes nothing.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configSections, createComposition } from "@pane-ade/composition/server";
import { z } from "zod";
import { formatWithBiome } from "../lib/format.ts";
import { renderConfigDocs, walkConfig } from "./config-docs-walk.ts";

const ROOT = join(import.meta.dir, "../..");
const EXAMPLE = "pane-ade.example.json";
const EXAMPLE_PATH = join(ROOT, "docs", "examples", EXAMPLE);
const OUT = join(ROOT, "docs", "gen", "config.md");
const CHECK = process.argv.includes("--check");

// The input side: what a user writes, before defaults, transforms and preprocessing.
const JSON_SCHEMA = {
  io: "input",
  unrepresentable: "any",
  cycles: "ref",
  reused: "inline",
} as const;

function isZodSchema(value: unknown): value is z.ZodType {
  return value instanceof z.ZodType;
}

const composition = createComposition();
const sections = Object.fromEntries(
  Object.entries(configSections(composition.server)).flatMap(([key, section]) =>
    isZodSchema(section.schema) ? [[key, z.toJSONSchema(section.schema, JSON_SCHEMA)]] : [],
  ),
);

const parsed: unknown = JSON.parse(readFileSync(EXAMPLE_PATH, "utf8"));
if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
  console.error(`${EXAMPLE}: expected a JSON object`);
  process.exit(1);
}

const docs = walkConfig({
  config: Object.fromEntries(Object.entries(parsed)),
  sections,
  paneConfig(type) {
    const schema = composition.catalog.panes[type]?.configSchema;
    return schema ? z.toJSONSchema(schema, JSON_SCHEMA) : undefined;
  },
});

if (docs.problems.length > 0) {
  console.error(`docs/gen/config.md: ${EXAMPLE} cannot be documented:`);
  for (const problem of docs.problems) console.error(`  ${problem}`);
  process.exit(1);
}

// The repo formatter aligns the tables.
if (!CHECK) {
  const text = formatWithBiome(OUT, renderConfigDocs(docs, EXAMPLE));
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`wrote docs/gen/config.md (${docs.sections.length} sections)`);
}
