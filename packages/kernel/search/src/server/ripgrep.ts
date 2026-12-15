import { createHash, randomUUID } from "node:crypto";
import {
  fsErrorCode,
  HOST_CACHE_DIR,
  type Host,
  type HostProcess,
  isAbsentError,
  isWindowsPath,
  LOCAL_HOST_ID,
  PaneAdeError,
} from "@pane-ade/sdk";
import { rgPath } from "@vscode/ripgrep";
import { isAbsolute, join, relative, resolve } from "pathe";
import { z } from "zod";
import {
  DEFAULT_SEARCH_RULES,
  type SearchRules,
  type TextHit,
  type TextSearchResult,
} from "../shared/index.ts";

// Directories descended; ripgrep counts the file name as one more level.
const MAX_DEPTH = 12;
const TIMEOUT_MS = 10000;
const MAX_MATCHES_PER_FILE = 5;
const MAX_LINE_LENGTH = 300;

// @unit search.rg-program Choose the ripgrep a host runs
// The ripgrep that ships with the server is a file of this machine, so it runs on
// the local host. Another host runs the one its helper carries (unpacked once under the
// cache folder there), the same version everywhere, whatever the user has installed. A helper
// that has none (it could not unpack it) falls back to the `rg` on the user's login PATH.
function ripgrepFor(host: Host): string {
  return host.id === LOCAL_HOST_ID ? rgPath : (host.ripgrep ?? "rg");
}

// @unit search.rg-ignore-file Write the ignore patterns to a file on the host and name it
// The patterns go to ripgrep as one gitignore-syntax file, so `!` re-includes, a trailing
// `/` hides a folder and a pattern without a slash matches at any depth. It sits in the
// host's cache folder and is named by its content, so a repeat search reuses it. It is
// written beside the target and renamed, so a search already reading it never sees a
// partial file.
async function ignoreFileFor(host: Host, patterns: readonly string[]): Promise<string> {
  const content = `${patterns.join("\n")}\n`;
  const name = createHash("sha1").update(content).digest("hex").slice(0, 16);
  const dir = join(host.home, HOST_CACHE_DIR);
  const path = join(dir, `search-${name}.ignore`);
  try {
    await host.fs.stat(path);
    return path;
  } catch (error) {
    if (!isAbsentError(error)) throw error;
  }
  await host.fs.mkdir(dir, { recursive: true });
  const staging = `${path}.${randomUUID()}`;
  await host.fs.writeFile(staging, new TextEncoder().encode(content));
  await host.fs.rename(staging, path);
  return path;
}

// @unit search.rg-base-args Build the ripgrep arguments one search runs with
// No ignore file of the workspace is read (.gitignore, .ignore): ripgrep gets only the
// configured patterns. The `hidden` patterns come first and the `ignore` patterns after
// them, so `ignore` wins and its `!` lines bring back what `hidden` skipped. With
// `showHidden` set the `hidden` patterns are left out. The version-control folder
// always stays out.
async function baseArgs(host: Host, rules: SearchRules): Promise<string[]> {
  const args = [
    "--no-require-git",
    "--path-separator",
    "/",
    `--max-depth=${MAX_DEPTH + 1}`,
    "--glob",
    "!**/.git/**",
    "--no-ignore",
    "--hidden",
  ];
  const patterns = rules.showHidden ? rules.ignore : [...rules.hidden, ...rules.ignore];
  // @call search.rg-ignore-file Put the configured patterns where ripgrep can read them
  if (patterns.length > 0) args.push("--ignore-file", await ignoreFileFor(host, patterns));
  return args;
}

/** Why a ripgrep could not start on a host, in words that name the program and the host. */
function startFailure(host: Host, error: unknown): PaneAdeError {
  const missing = fsErrorCode(error) === "ENOENT";
  if (missing) {
    return new PaneAdeError(
      host.ripgrep === null
        ? `search needs ripgrep: the helper on host ${host.id} could not unpack its own (the connection warned why) and no rg is on the user's login PATH there`
        : `the ripgrep the helper unpacked on host ${host.id} is gone (${host.ripgrep}): reconnect the host`,
    );
  }
  const reason = error instanceof Error ? error.message : String(error);
  return new PaneAdeError(`ripgrep failed to start on host ${host.id}: ${reason}`);
}

// @unit search.rg-run Run ripgrep on a host and stream its stdout lines
// `onLine` returns false to stop early, which kills the process. Exit
// code 1 (no match) is an empty result. A spawn failure, or exit code 2 with
// nothing emitted, rejects so a broken install is not read as "no results".
// An aborted signal or the timeout stops the process and resolves with what
// was collected, reporting which of the two cut the run short. A timeout that
// is already spent (zero or less) skips the process and reports a timeout, so
// the answer never depends on how fast the machine starts ripgrep.
function runRipgrep(
  host: Host,
  cwd: string,
  args: readonly string[],
  onLine: (line: string) => boolean,
  signal?: AbortSignal,
  timeoutMs = TIMEOUT_MS,
): Promise<"complete" | "timed-out" | "aborted"> {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) return resolvePromise("aborted");
    if (timeoutMs <= 0) return resolvePromise("timed-out");
    const decoder = new TextDecoder();
    let child: HostProcess | null = null;
    let buffer = "";
    let stderr = "";
    let emitted = false;
    let done = false;
    let outcome: "complete" | "timed-out" | "aborted" = "complete";
    const finish = (error?: Error): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      void child?.kill();
      if (error) reject(error);
      else resolvePromise(outcome);
    };
    const onAbort = (): void => {
      outcome = "aborted";
      finish();
    };
    const timer = setTimeout(() => {
      outcome = "timed-out";
      finish();
    }, timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    const onData = (bytes: Uint8Array): void => {
      if (done) return;
      buffer += decoder.decode(bytes, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line) {
          emitted = true;
          if (!onLine(line)) {
            finish();
            return;
          }
        }
        newline = buffer.indexOf("\n");
      }
    };
    host.exec
      .spawn({
        command: ripgrepFor(host),
        args,
        cwd,
        onData,
        onStderr: (bytes) => {
          stderr = (stderr + new TextDecoder().decode(bytes)).slice(-500);
        },
        onExit: ({ code }) => {
          if (buffer && !done) onLine(buffer);
          if (code === 2 && !emitted) finish(new PaneAdeError(`ripgrep failed: ${stderr.trim()}`));
          else finish();
        },
      })
      .then(
        (started) => {
          child = started;
          if (done) return void started.kill();
          // NOTE: Ripgrep must not wait on standard input.
          void started.close();
        },
        (error: unknown) => finish(startFailure(host, error)),
      );
  });
}

/**
 * A path as ripgrep printed it, in wire form and relative to the root. `--path-separator /` is
 * honored for `--files` but not for the paths of `--json` matches, which keep `\` on a Windows host
 * (this machine's, or one reached over SSH: its home has a drive).
 */
function relativeOutput(host: Host, text: string): string {
  const wire = isWindowsPath(host.home) ? text.replaceAll("\\", "/") : text;
  return wire.replace(/^\.[\\/]/, "");
}

// @unit search.rg-list-files List workspace files with ripgrep
// `rg --files` applies the search rules: the configured hidden patterns (unless
// `showHidden` is set) and ignore patterns. Output is capped at `max` paths.
export async function listFiles(
  host: Host,
  root: string,
  max: number,
  rules: SearchRules = DEFAULT_SEARCH_RULES,
): Promise<string[]> {
  const files: string[] = [];
  // @call search.rg-base-args Build the ripgrep arguments
  // The path is named so ripgrep never reads the piped standard input as the thing to search.
  const args = ["--files", ...(await baseArgs(host, rules)), "."];
  // @call search.rg-run Run ripgrep
  await runRipgrep(host, root, args, (line) => {
    files.push(relativeOutput(host, line));
    return files.length < max;
  });
  return files.sort();
}

const rgMatchSchema = z.object({
  type: z.literal("match"),
  data: z.object({
    path: z.object({ text: z.string() }),
    lines: z.object({ text: z.string().optional() }),
    line_number: z.number().int().positive(),
    submatches: z.array(z.object({ start: z.number().int() })),
  }),
});

function parseMatch(line: string): z.infer<typeof rgMatchSchema>["data"] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  const parsed = rgMatchSchema.safeParse(raw);
  return parsed.success ? parsed.data.data : null;
}

// @unit search.rg-search-text Search workspace file contents with ripgrep
// Smart-case, literal match (the query is never a regex), a few hits
// per file, stopping once `limit` hits are collected. A run cut short by the
// timeout or by cancellation returns its hits with `partial: true`, so a
// truncated list is never read as the complete answer.
export async function searchText(
  host: Host,
  root: string,
  query: string,
  limit: number,
  signal?: AbortSignal,
  timeoutMs?: number,
  rules: SearchRules = DEFAULT_SEARCH_RULES,
  paths: readonly string[] = [],
): Promise<TextSearchResult> {
  if (!query) return { matches: [], partial: false };
  // Only files under the root count: a path outside it is dropped, and a list left empty matches nothing, not the whole workspace.
  const targets = [
    ...new Set(
      paths
        .map((path) => relative(root, path))
        .filter((rel) => rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)),
    ),
  ];
  if (paths.length > 0 && targets.length === 0) return { matches: [], partial: false };
  const hits: TextHit[] = [];
  // @call search.rg-base-args Build the ripgrep arguments
  const args = [
    "--json",
    "--smart-case",
    "--fixed-strings",
    `--max-count=${MAX_MATCHES_PER_FILE}`,
    ...(await baseArgs(host, rules)),
    "--",
    query,
    ...(targets.length > 0 ? targets : ["."]),
  ];
  // @call search.rg-run Run ripgrep
  const outcome = await runRipgrep(
    host,
    root,
    args,
    (line) => {
      // Non-match events (begin, end, summary) are expected and skipped.
      const data = parseMatch(line);
      if (!data) return true;
      const relative = relativeOutput(host, data.path.text);
      const text = (data.lines.text ?? "").replace(/\r?\n$/, "");
      hits.push({
        path: resolve(root, relative),
        relative,
        line: data.line_number,
        // NOTE: submatch offsets are bytes; callers want a 1-based column.
        col: byteToIndex(text, data.submatches[0]?.start ?? 0) + 1,
        text: text.trim().slice(0, MAX_LINE_LENGTH),
      });
      return hits.length < limit;
    },
    signal,
    timeoutMs,
  );
  return { matches: hits, partial: outcome !== "complete" };
}

function byteToIndex(text: string, byteOffset: number): number {
  return Buffer.from(text, "utf8").subarray(0, byteOffset).toString("utf8").length;
}
