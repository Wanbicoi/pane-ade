import { type Host, PaneAdeError } from "@pane-ade/sdk";
import type { PatchOptions } from "../shared/contract/service.ts";
import type { FilePatch } from "../shared/contract/types.ts";
import { runGit } from "./cli.ts";
import { isErrnoError } from "./errors.ts";
import {
  contentOnDisk,
  hasBinaryContent,
  MAX_DIFF_BYTES,
  type OpenRepository,
  openRepository,
  repoPathOf,
} from "./git.ts";
import { type ResolvedRange, resolveRange } from "./range.ts";

const PATCH_TIMEOUT_MS = 30_000;
const LISTING_TIMEOUT_MS = 10_000;
/** How long the repository and range a read resolved are reused by the reads that follow it. */
const RESOLVED_TTL_MS = 30_000;
const MAX_RESOLVED = 16;

/** A diff driver or a textconv filter named in the repository's config would run a command; a patch is only text. */
const PLAIN_TEXT_ONLY = ["--no-ext-diff", "--no-textconv"];

const TOO_LARGE: FilePatch = { status: "too-large", patch: "" };
const BINARY: FilePatch = { status: "binary", patch: "" };

/** One file's patch asked for: where git runs, which file, and against what. */
interface PatchRequest {
  hostId: string;
  host: Host;
  workspaceRoot: string;
  absolutePath: string;
  options: PatchOptions;
}

interface Resolved {
  repo: OpenRepository;
  /** Null when the patch compares HEAD with the working tree. */
  sides: ResolvedRange | null;
}

interface CachedResolution {
  at: number;
  value: Promise<Resolved>;
}

/**
 * A unified diff that adds a whole file, as git prints a new file.
 * @public Tested directly; `readUntracked` is the caller.
 */
export function additionPatch(path: string, text: string): FilePatch {
  const header = [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${path}`,
  ];
  if (text === "") return { status: "ok", patch: `${header.join("\n")}\n` };
  const endsWithNewline = text.endsWith("\n");
  const lines = (endsWithNewline ? text.slice(0, -1) : text).split("\n");
  const body = lines.map((line) => `+${line}`);
  if (!endsWithNewline) body.push("\\ No newline at end of file");
  return {
    status: "ok",
    patch: `${[...header, `@@ -0,0 +1,${lines.length} @@`, ...body].join("\n")}\n`,
  };
}

function isOutputOverflow(error: unknown): boolean {
  return error instanceof Error && isErrnoError(error.cause) && error.cause.code === "ENOBUFS";
}

// @unit git.read-untracked Build the patch of a file git does not track as all added
// A diff against git leaves a new file out, so its patch is written from the
// file on disk, refused when it is binary or too large like any other.
async function readUntracked(host: Host, absolutePath: string, path: string): Promise<FilePatch> {
  const content = await contentOnDisk(host, absolutePath);
  if (content.kind === "too-large") return TOO_LARGE;
  if (content.kind === "missing") return { status: "ok", patch: "" };
  if (hasBinaryContent(content)) return BINARY;
  return additionPatch(path, content.text);
}

// @unit git.is-untracked Tell whether a file exists in the working tree without git tracking it
async function isUntracked(repo: OpenRepository, repoPath: string): Promise<boolean> {
  // @call git.run-command Ask whether git tracks the file
  const result = await runGit(
    repo.host,
    repo.workdir,
    ["ls-files", "--others", "--exclude-standard", "-z", "--", repoPath],
    LISTING_TIMEOUT_MS,
  );
  return result.code === 0 && result.stdout !== "";
}

interface DiffArguments {
  sides: ResolvedRange | null;
  repoPath: string;
  ignoreWhitespace: boolean;
}

function diffArguments({ sides, repoPath, ignoreWhitespace }: DiffArguments): string[] {
  const base = sides ? sides.base : "HEAD";
  const operands = sides?.head ? [base, sides.head] : [base];
  return [
    "diff",
    "-U3",
    "--no-color",
    ...PLAIN_TEXT_ONLY,
    "--no-renames",
    ...(ignoreWhitespace ? ["-w"] : []),
    ...operands,
    "--",
    repoPath,
  ];
}

// @unit git.resolve-patch-range Open the repository and resolve the range once for the reads of one review
// A review asks for many files of the same range, and opening the repository
// and resolving the range cost a few git runs each, so they are done once per
// range for a short while. A caller that wants the range read again says `fresh`.
function createResolver(): (request: PatchRequest) => Promise<Resolved> {
  const resolved = new Map<string, CachedResolution>();
  return ({ hostId, host, workspaceRoot, options }) => {
    const key = JSON.stringify([hostId, workspaceRoot, options.range ?? null]);
    const hit = resolved.get(key);
    const now = Date.now();
    if (hit && !options.fresh && now - hit.at < RESOLVED_TTL_MS) return hit.value;
    const value = (async (): Promise<Resolved> => {
      const repo = await openRepository(host, workspaceRoot);
      if (!repo) throw new PaneAdeError("workspace is not a git repository");
      // @call git.resolve-range Find the commits the range names
      const sides = options.range ? await resolveRange(host, workspaceRoot, options.range) : null;
      return { repo, sides };
    })();
    resolved.delete(key);
    resolved.set(key, { at: now, value });
    const oldest = resolved.keys().next().value;
    if (resolved.size > MAX_RESOLVED && oldest !== undefined) resolved.delete(oldest);
    // A failure is the answer for this call only: the next one asks again.
    value.catch(() => {
      if (resolved.get(key)?.value === value) resolved.delete(key);
    });
    return value;
  };
}

// @unit git.file-patch Build the unified diff of one workspace file between two sides
// The sides are HEAD and the working tree, or those of a revision range. One git
// run answers for the file, and the answer is the changed hunks with a few lines
// of context, so a long file costs what its changes weigh and not what it does.
// A repository with no commit has no HEAD to diff against, so a file read against
// HEAD there reads as added.
async function readPatchFrom(
  { repo, sides }: Resolved,
  { host, workspaceRoot, absolutePath, options }: PatchRequest,
): Promise<FilePatch> {
  // @call git.repo-path Name the file the way git does
  const repoPath = repoPathOf(repo, workspaceRoot, absolutePath);
  let output: Awaited<ReturnType<typeof runGit>>;
  try {
    // @call git.run-command Diff the file between the two sides
    output = await runGit(
      repo.host,
      repo.workdir,
      diffArguments({ sides, repoPath, ignoreWhitespace: options.ignoreWhitespace === true }),
      PATCH_TIMEOUT_MS,
    );
  } catch (error) {
    if (isOutputOverflow(error)) return TOO_LARGE;
    throw error;
  }
  if (output.code !== 0) {
    if (!options.range) return readUntracked(host, absolutePath, repoPath);
    throw new PaneAdeError("git diff failed");
  }
  if (output.stdout === "") {
    // @call git.read-untracked Write the patch of a file git does not track
    return !sides?.head && (await isUntracked(repo, repoPath))
      ? readUntracked(host, absolutePath, repoPath)
      : { status: "ok", patch: "" };
  }
  if (
    /^Binary files .* differ$/m.test(output.stdout) ||
    output.stdout.includes("GIT binary patch")
  ) {
    return BINARY;
  }
  if (Buffer.byteLength(output.stdout) > MAX_DIFF_BYTES) return TOO_LARGE;
  return { status: "ok", patch: output.stdout };
}

// @unit git.create-patch-reader Read files' patches, reusing the repository and range a review already resolved
export function createPatchReader(): (request: PatchRequest) => Promise<FilePatch> {
  const resolve = createResolver();
  return async (request) => {
    // @call git.file-patch Diff the file once the repository and range are known
    return readPatchFrom(await resolve(request), request);
  };
}
