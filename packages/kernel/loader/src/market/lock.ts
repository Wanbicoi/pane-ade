import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { panesDir } from "../discover.ts";
import { parseOrThrow } from "./parse.ts";

const lockEntrySchema = z.object({
  id: z.string(),
  repo: z.string(),
  ref: z.string().nullable(),
  commit: z.string(),
  installedAt: z.string(),
});

export type LockEntry = z.infer<typeof lockEntrySchema>;

const lockFileSchema = z.object({
  version: z.number().optional(),
  userPanes: z.array(lockEntrySchema).optional(),
});

const LOCK_FILE = "market.lock.json";

export function readLock(configDir: string): LockEntry[] {
  const file = join(configDir, LOCK_FILE);
  if (!existsSync(file)) return [];
  const parsed = parseOrThrow(lockFileSchema, JSON.parse(readFileSync(file, "utf8")), LOCK_FILE);
  return parsed.userPanes ?? [];
}

function writeLock(configDir: string, panes: LockEntry[]): void {
  const sorted = [...panes].sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(
    join(configDir, LOCK_FILE),
    `${JSON.stringify({ version: 1, userPanes: sorted }, null, 2)}\n`,
  );
}

export function upsertLock(configDir: string, entry: LockEntry): void {
  writeLock(configDir, [...readLock(configDir).filter((item) => item.id !== entry.id), entry]);
}

// @unit loader.market-list List the panes installed from the marketplace
export function listInstalled(configDir: string): LockEntry[] {
  return readLock(configDir);
}

// @unit loader.market-remove Remove a marketplace-installed pane
// Only panes recorded in the lock file can be removed this way, so a
// folder the user wrote is never deleted by mistake. The pane's data folder
// is left alone.
export function removePanePackage(configDir: string, id: string): void {
  const lock = readLock(configDir);
  if (!lock.some((item) => item.id === id)) {
    throw new Error(`${id} was not installed from the marketplace`);
  }
  rmSync(join(panesDir(configDir), id), { recursive: true, force: true });
  writeLock(
    configDir,
    lock.filter((item) => item.id !== id),
  );
}
