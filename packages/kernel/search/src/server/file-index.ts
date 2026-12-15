import { type Host, isAbsentError, PaneAdeError } from "@pane-ade/sdk";
import { basename, resolve } from "pathe";
import {
  DEFAULT_SEARCH_RULES,
  type FileHit,
  type SearchRules,
  type SearchService,
  type TextSearchResult,
} from "../shared/index.ts";
import { listFiles, searchText } from "./ripgrep.ts";

const PREFERRED_FILES = new Set([
  "readme.md",
  "package.json",
  "pane-ade.json",
  "tsconfig.json",
  "biome.json",
  "makefile",
  "cargo.toml",
  "pyproject.toml",
  "go.mod",
]);

const MAX_FILES = 50000;
const INDEX_TTL_MS = 30000;
const CACHE_LIMIT = 8;

const DIRECT_MATCH_SCORE = 80;
const MAX_LEADING_PENALTY = 40;
/** Extra score when the file name, not just the path, starts with the query. */
const NAME_PREFIX_BONUS = 15;
const PREFERRED_FILE_BONUS = 12;
/** NOTE: Deeper paths score lower, so the shallowest match wins ties. */
const DEPTH_PENALTY = 1.5;
/** Score for a scattered subsequence match, before its own bonus and penalty. */
const SUBSEQUENCE_BASE_SCORE = 20;
const SUBSEQUENCE_BONUS_SCALE = 0.5;
const SUBSEQUENCE_BONUS_CAP = 18;
const STREAK_BONUS = 2;
const POSITION_PENALTY = 0.1;

function extensionOf(relativePath: string): string {
  const name = basename(relativePath);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

function normalizeExtensions(extensions?: readonly string[]): Set<string> | null {
  if (!extensions || extensions.length === 0) return null;
  const allowed = new Set<string>();
  for (const extension of extensions) {
    const trimmed = extension.trim().toLowerCase();
    if (!trimmed) continue;
    allowed.add(trimmed.startsWith(".") ? trimmed : `.${trimmed}`);
  }
  return allowed.size > 0 ? allowed : null;
}

/** The folder's stat, or null when there is nothing there; a host that cannot answer throws. */
async function statOrNull(host: Host, path: string): Promise<{ isDirectory: boolean } | null> {
  try {
    return await host.fs.stat(path);
  } catch (error) {
    if (isAbsentError(error)) return null;
    throw error;
  }
}

export class FileIndex implements SearchService {
  private cache = new Map<string, { entries: string[]; builtAt: number }>();

  /**
   * @param hostFor the host a workspace runs on, by name: the index lists and greps its files there.
   * @param now the clock index timestamps are read from, injected so a test can age the cache.
   */
  constructor(
    private readonly hostFor: (hostId: string) => Promise<Host>,
    private readonly now: () => number = Date.now,
  ) {}

  // @unit search.search Search the workspace file index
  // Lists the workspace once through ripgrep (the hidden and ignore patterns), then
  // ranks paths with a direct-substring score plus a fuzzy fallback.
  async search(
    hostId: string,
    root: string,
    query: string,
    limit: number,
    extensions?: readonly string[],
    rules: SearchRules = DEFAULT_SEARCH_RULES,
  ): Promise<FileHit[]> {
    const host = await this.hostFor(hostId);
    const absolute = resolve(root.trim());
    const info = await statOrNull(host, absolute);
    if (!info?.isDirectory) return [];
    if (absolute === "/") throw new PaneAdeError("workspace root not usable for search");

    // @call search.entries Build file index
    const entries = await this.entries(host, absolute, rules);
    if (entries.length === 0) return [];

    const allowed = normalizeExtensions(extensions);
    const needle = query.toLowerCase();
    const scored: { relative: string; score: number }[] = [];
    for (const relativePath of entries) {
      if (allowed && !allowed.has(extensionOf(relativePath))) continue;
      // @call search.match-score Score path match
      const score = matchScore(needle, relativePath);
      if (score < 0) continue;
      scored.push({ relative: relativePath, score });
    }
    scored.sort((a, b) => b.score - a.score || a.relative.localeCompare(b.relative));
    return scored.slice(0, limit).map(({ relative }) => ({
      path: resolve(absolute, relative),
      relative,
    }));
  }

  // @unit search.search-text Search workspace file contents
  async searchText(
    hostId: string,
    root: string,
    query: string,
    limit: number,
    rules: SearchRules,
    paths: readonly string[],
    signal?: AbortSignal,
  ): Promise<TextSearchResult> {
    const host = await this.hostFor(hostId);
    const absolute = resolve(root.trim());
    const info = await statOrNull(host, absolute);
    if (!info?.isDirectory) return { matches: [], partial: false };
    if (absolute === "/") throw new PaneAdeError("workspace root not usable for search");
    // @call search.rg-search-text Search contents with ripgrep
    return searchText(host, absolute, query, limit, signal, undefined, rules, paths);
  }

  // @unit search.invalidate Invalidate a workspace index
  invalidate(hostId: string, root: string): void {
    const absolute = resolve(root.trim());
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${hostId}\0${absolute}\0`)) this.cache.delete(key);
    }
  }

  // @unit search.entries Build the workspace file index
  // One index per host, root and rule set, so changing the ignore config or flipping
  // the hidden switch never serves a list built under other rules.
  private async entries(host: Host, root: string, rules: SearchRules): Promise<string[]> {
    const key = `${host.id}\0${root}\0${JSON.stringify(rules)}`;
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.builtAt < INDEX_TTL_MS) return cached.entries;

    // @call search.rg-list-files List files with ripgrep
    const entries = await listFiles(host, root, MAX_FILES, rules);
    this.cache.set(key, { entries, builtAt: this.now() });
    while (this.cache.size > CACHE_LIMIT) {
      const oldest = [...this.cache.entries()].sort((a, b) => a[1].builtAt - b[1].builtAt)[0];
      if (!oldest) break;
      this.cache.delete(oldest[0]);
    }
    return entries;
  }
}

// @unit search.match-score Score a file path match
function matchScore(needle: string, relativePath: string): number {
  if (!needle) return 0;
  const lower = relativePath.toLowerCase();
  const name = basename(lower);
  const direct = lower.indexOf(needle);
  if (direct >= 0) {
    let score =
      DIRECT_MATCH_SCORE -
      Math.min(direct, MAX_LEADING_PENALTY) +
      (name.startsWith(needle) ? NAME_PREFIX_BONUS : 0);
    score -= lower.split("/").length * DEPTH_PENALTY;
    if (PREFERRED_FILES.has(name)) score += PREFERRED_FILE_BONUS;
    return score;
  }

  let cursor = 0;
  let streak = 0;
  let bonus = 0;
  for (const char of needle) {
    const found = lower.indexOf(char, cursor);
    if (found < 0) return -1;
    streak = found === cursor ? streak + 1 : 1;
    bonus += streak * STREAK_BONUS - found * POSITION_PENALTY;
    cursor = found + 1;
  }
  return (
    SUBSEQUENCE_BASE_SCORE -
    Math.min(bonus * SUBSEQUENCE_BONUS_SCALE, SUBSEQUENCE_BONUS_CAP) -
    lower.split("/").length * DEPTH_PENALTY
  );
}
