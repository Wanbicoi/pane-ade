#!/usr/bin/env bun
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { MIGRATIONS } from "@pane-ade/composition/server";
import { migrate, openDatabase } from "@pane-ade/db";
import { readPackageJsonFile } from "../lib/package-json.ts";
import { runCommand } from "../lib/process.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT_FILE = join(ROOT, "packages", "kernel", "db", "src", "schema.generated.ts");

const COLUMN_OVERRIDES = {
  columns: {
    "agent_records.id": "string",
    "panes.id": "string",
    "settings.key": "string",
    "surface_nodes.id": "string",
    "surfaces.id": "string",
    "terminal_sessions.id": "string",
    "workspaces.id": "string",
  },
};

function resolveBin(packageName: string, binName: string): string {
  const require = createRequire(import.meta.url);
  const packageJsonPath = require.resolve(`${packageName}/package.json`);
  const packageJson = readPackageJsonFile(packageJsonPath);
  const bin = typeof packageJson.bin === "string" ? packageJson.bin : packageJson.bin?.[binName];
  if (!bin) throw new Error(`${packageName} does not expose the ${binName} binary`);
  return join(dirname(packageJsonPath), bin);
}

const tmpDir = mkdtempSync(join(tmpdir(), "pane-ade-db-codegen-"));
const dbPath = join(tmpDir, "schema.db");

try {
  const db = openDatabase(dbPath);
  try {
    await migrate(db, MIGRATIONS);
  } finally {
    await db.destroy();
  }

  await runCommand([
    process.execPath,
    resolveBin("kysely-codegen", "kysely-codegen"),
    "--dialect",
    "kysely-bun-sqlite",
    "--url",
    dbPath,
    "--out-file",
    OUT_FILE,
    "--overrides",
    JSON.stringify(COLUMN_OVERRIDES),
  ]);

  await runCommand([
    process.execPath,
    resolveBin("@biomejs/biome", "biome"),
    "format",
    "--write",
    OUT_FILE,
  ]);

  console.log(`generated ${OUT_FILE}`);
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
