import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { CommandRunner } from "@pane-ade/sdk/server";
import { z } from "zod";
import { panesDir, readDescriptor } from "../discover.ts";
import { bunCli } from "../self-command.ts";
import { cloneShallow } from "./git.ts";
import type { IndexEntry } from "./index.ts";
import {
  diffSummaries,
  type InspectSummary,
  inspectPane,
  type Preview,
  type UpdateDiff,
} from "./inspect.ts";
import { type LockEntry, readLock, upsertLock } from "./lock.ts";
import { parseOrThrow } from "./parse.ts";

interface Fetched {
  dir: string;
  commit: string;
  summary: InspectSummary;
}

interface RepoRef {
  repo: string;
  ref?: string | null;
}

interface MarketEntry extends RepoRef {
  id: string;
  slot?: string;
}

const paneDependenciesSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

function fetchAndValidate(
  configDir: string,
  entry: MarketEntry,
  builtinIds: readonly string[],
  runner: CommandRunner,
): Fetched {
  mkdirSync(join(configDir, ".market"), { recursive: true });
  const dir = mkdtempSync(join(configDir, ".market", "tmp-"));
  try {
    const commit = cloneShallow(runner, entry.repo, entry.ref ?? null, dir);
    // NOTE: Only the working tree is wanted; the lock file records the commit.
    rmSync(join(dir, ".git"), { recursive: true, force: true });
    const descriptor = readDescriptor(dir);
    if (typeof descriptor === "string") throw new Error(`not a valid pane: ${descriptor}`);
    if (descriptor.id !== entry.id) {
      throw new Error(`the repository's pane id "${descriptor.id}" does not match "${entry.id}"`);
    }
    if (descriptor.slot === null && builtinIds.includes(descriptor.id)) {
      throw new Error(
        `id "${descriptor.id}" is a built-in pane; a replacement must declare "slot": "${descriptor.id}"`,
      );
    }
    if (descriptor.slot !== null && !builtinIds.includes(descriptor.slot)) {
      throw new Error(`slot "${descriptor.slot}" is not a built-in pane`);
    }
    if (entry.slot !== undefined && entry.slot !== descriptor.slot) {
      throw new Error(
        `the index says slot "${entry.slot}" but the pane declares "${descriptor.slot}"`,
      );
    }
    return { dir, commit, summary: inspectPane(dir) };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * NOTE: `bun install` can run lifecycle scripts (`postinstall` and friends) of the
 * packages it installs. They are disabled; a pane that needs one will not work.
 */
function installDependencies(dir: string, runner: CommandRunner): void {
  const parsed = parseOrThrow(
    paneDependenciesSchema,
    JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
    `package.json in ${dir}`,
  );
  if (Object.keys(parsed.dependencies ?? {}).length === 0) return;
  const bun = bunCli();
  const result = runner.run(bun.command, ["install", "--ignore-scripts", "--production"], {
    cwd: dir,
    env: bun.env,
  });
  if (result.exitCode !== 0) {
    throw new Error(`bun install failed: ${result.stderr.trim()}`);
  }
}

function previewFrom(fetched: Fetched, entry: RepoRef): Preview {
  return {
    ...fetched.summary,
    commit: fetched.commit,
    repo: entry.repo,
    ref: entry.ref ?? null,
  };
}

interface PlaceFetchedOptions {
  configDir: string;
  fetched: Fetched;
  target: string;
  lock: LockEntry;
  /** The installed copy to restore if the new one fails; omitted on install. */
  backup?: string;
  runner: CommandRunner;
}

function placeFetched(options: PlaceFetchedOptions): void {
  if (options.backup) {
    rmSync(options.backup, { recursive: true, force: true });
    renameSync(options.target, options.backup);
  }
  try {
    renameSync(options.fetched.dir, options.target);
    installDependencies(options.target, options.runner);
  } catch (error) {
    rmSync(options.target, { recursive: true, force: true });
    if (options.backup) renameSync(options.backup, options.target);
    throw error;
  }
  if (options.backup) rmSync(options.backup, { recursive: true, force: true });
  upsertLock(options.configDir, options.lock);
}

function installedAt(now: (() => number) | undefined): string {
  return new Date((now ?? Date.now)()).toISOString();
}

interface InstallOptions {
  configDir: string;
  entry: IndexEntry;
  builtinIds: readonly string[];
  runner: CommandRunner;
  /** Called with what was fetched; return false to abandon with nothing left behind. */
  confirm(preview: Preview): boolean | Promise<boolean>;
  now?: () => number;
}

// @unit loader.market-preview Fetch a listed pane and summarize it without installing
// Backs `pane-ade market info`: the user reads what it declares and what the
// scan found, then the source, before deciding.
export function previewPane(
  configDir: string,
  entry: IndexEntry,
  builtinIds: readonly string[],
  runner: CommandRunner,
): Preview {
  const fetched = fetchAndValidate(configDir, entry, builtinIds, runner);
  rmSync(fetched.dir, { recursive: true, force: true });
  return previewFrom(fetched, entry);
}

// @unit loader.market-install Install a listed pane after the user confirms its disclosure
// Clones to a temp folder, validates it, shows the summary through
// `confirm`, and only then moves it into `user-panes/<id>`. Nothing is installed
// on refusal, and a failed dependency install rolls everything back.
export async function installPane(
  options: InstallOptions,
): Promise<{ installed: boolean; dir: string }> {
  const { configDir, entry } = options;
  const target = join(panesDir(configDir), entry.id);
  if (existsSync(target)) {
    throw new Error(`${entry.id} is already installed; use \`pane-ade market update\``);
  }
  const fetched = fetchAndValidate(configDir, entry, options.builtinIds, options.runner);
  try {
    if (!(await options.confirm(previewFrom(fetched, entry)))) {
      return { installed: false, dir: target };
    }
    mkdirSync(panesDir(configDir), { recursive: true });
    placeFetched({
      configDir,
      fetched,
      target,
      runner: options.runner,
      lock: {
        id: entry.id,
        repo: entry.repo,
        ref: entry.ref ?? null,
        commit: fetched.commit,
        installedAt: installedAt(options.now),
      },
    });
    return { installed: true, dir: target };
  } finally {
    rmSync(fetched.dir, { recursive: true, force: true });
  }
}

interface UpdateOptions {
  configDir: string;
  id: string;
  builtinIds: readonly string[];
  runner: CommandRunner;
  confirm(preview: Preview, diff: UpdateDiff): boolean | Promise<boolean>;
  now?: () => number;
}

// @unit loader.market-update Update an installed pane, showing what changed in what it can do
// Re-clones the locked repository, diffs declared capabilities and
// detected API use against the installed copy, and asks again: an update is
// new code, so it gets the same gate as an install.
export async function updatePanePackage(
  options: UpdateOptions,
): Promise<{ updated: boolean; reason?: "up-to-date" | "declined" }> {
  const { configDir, id } = options;
  const locked = readLock(configDir).find((item) => item.id === id);
  if (!locked) throw new Error(`${id} was not installed from the marketplace`);
  const target = join(panesDir(configDir), id);
  if (!existsSync(target)) {
    throw new Error(`${id} is in the lock file but missing from ${panesDir(configDir)}`);
  }
  const source: MarketEntry = { id, repo: locked.repo, ref: locked.ref };
  const fetched = fetchAndValidate(configDir, source, options.builtinIds, options.runner);
  const backup = join(configDir, ".market", `old-${id}`);
  try {
    if (fetched.commit === locked.commit) return { updated: false, reason: "up-to-date" };
    const preview = previewFrom(fetched, locked);
    const diff = diffSummaries(inspectPane(target), fetched.summary, locked.commit, fetched.commit);
    if (!(await options.confirm(preview, diff))) return { updated: false, reason: "declined" };
    placeFetched({
      configDir,
      fetched,
      target,
      backup,
      runner: options.runner,
      lock: {
        ...locked,
        commit: fetched.commit,
        installedAt: installedAt(options.now),
      },
    });
    return { updated: true };
  } finally {
    rmSync(fetched.dir, { recursive: true, force: true });
  }
}
