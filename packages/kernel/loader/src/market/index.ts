import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { errorMessage } from "@pane-ade/sdk";
import type { CommandRunner } from "@pane-ade/sdk/server";
import { z } from "zod";
import { cloneShallow, git, normalizeSource, refuseOptionLike } from "./git.ts";
import { parseOrThrow } from "./parse.ts";

/*
 * The marketplace is a git repository used as an index: no server, no accounts.
 * Everything fetched from it is untrusted input. Inspecting and installing a
 * pane never runs its code; the only process started is `bun install
 * --ignore-scripts`, and only when the pane has runtime dependencies.
 */

const indexEntry = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, "id must be lowercase letters, digits and dashes"),
  name: z.string().min(1),
  description: z.string(),
  repo: z.string().min(1),
  ref: z.string().min(1).optional(),
  slot: z.string().optional(),
  capabilities: z.array(z.string()).optional(),
});

const indexSchema = z.object({
  version: z.literal(1),
  userPanes: z.array(indexEntry),
});

export type IndexEntry = z.infer<typeof indexEntry>;
type MarketIndex = z.infer<typeof indexSchema>;

function parseIndex(text: string): MarketIndex {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`index.json is not valid JSON: ${errorMessage(error)}`);
  }
  const parsed = parseOrThrow(indexSchema, raw, "index");
  const seen = new Set<string>();
  for (const entry of parsed.userPanes) {
    if (seen.has(entry.id)) throw new Error(`invalid index: duplicate id "${entry.id}"`);
    seen.add(entry.id);
  }
  return parsed;
}

// @unit loader.market-fetch-index Fetch the marketplace index from a git repository
// Shallow-clones into `<config>/.market/index`, or fast-forwards an
// existing cache of the same source. A plain folder holding `index.json` is
// read in place.
export function fetchIndex(configDir: string, source: string, runner: CommandRunner): MarketIndex {
  refuseOptionLike(source, "index source");
  const local = resolve(source);
  if (existsSync(local) && statSync(local).isDirectory() && !existsSync(join(local, ".git"))) {
    return parseIndex(readFileSync(join(local, "index.json"), "utf8"));
  }
  const wanted = normalizeSource(source);
  const cache = join(configDir, ".market", "index");
  let current: string | null = null;
  if (existsSync(join(cache, ".git"))) {
    try {
      current = git(runner, ["remote", "get-url", "origin"], cache);
    } catch {
      current = null;
    }
  }
  if (current === wanted) {
    git(runner, ["fetch", "--depth", "1", "origin", "HEAD"], cache);
    git(runner, ["reset", "--hard", "FETCH_HEAD"], cache);
  } else {
    rmSync(cache, { recursive: true, force: true });
    mkdirSync(join(configDir, ".market"), { recursive: true });
    cloneShallow(runner, wanted, null, cache);
  }
  const file = join(cache, "index.json");
  if (!existsSync(file)) throw new Error("the index repository has no index.json at its root");
  return parseIndex(readFileSync(file, "utf8"));
}

// @unit loader.market-search Search the index by id, name, description and slot
export function searchIndex(index: MarketIndex, query: string): IndexEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return index.userPanes.filter((entry) => {
    const haystack =
      `${entry.id} ${entry.name} ${entry.description} ${entry.slot ?? ""}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
