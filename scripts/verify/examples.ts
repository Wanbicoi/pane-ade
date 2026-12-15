#!/usr/bin/env bun
/**
 * The `examples` verify step: install each example pane that carries a committed
 * `bun.lock` (frozen), then typecheck every example under `docs/examples/`.
 * A lock-carrying example is a standalone template users copy out of the repo
 * (jira), so its dependencies cannot come from the root workspace.
 *
 * Usage: `bun scripts/verify/examples.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const EXAMPLES = join(ROOT, "docs", "examples", "user-panes");

function run(command: string, args: readonly string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (import.meta.main) {
  for (const entry of readdirSync(EXAMPLES, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(EXAMPLES, entry.name);
    if (existsSync(join(dir, "bun.lock"))) run("bun", ["install", "--frozen-lockfile"], dir);
  }
  run("bunx", ["tsc", "-p", "docs/examples/tsconfig.json"], ROOT);
}
