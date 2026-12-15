import { type Host, PaneAdeError } from "@pane-ade/sdk";
import { type DiffRange, parseRange } from "../shared/range.ts";
import { runGit } from "./cli.ts";

export interface ResolvedRange {
  base: string;
  head: string | null;
}

async function git(host: Host, workdir: string, args: string[]): Promise<string | null> {
  const result = await runGit(host, workdir, args, 10_000);
  // NOTE: A plain non-zero exit is git's answer ("no such revision", "no merge
  // base"). A missing binary or a timeout is not, so `runGit` throws for those.
  if (result.code !== 0) return null;
  const text = result.stdout.trim();
  return text === "" ? null : text;
}

async function commitOf(host: Host, workdir: string, ref: string): Promise<string> {
  // NOTE: `--end-of-options` keeps the ref an operand; `^{commit}` peels tags.
  const id = await git(host, workdir, [
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${ref}^{commit}`,
  ]);
  if (!id) throw new PaneAdeError(`unknown revision: ${ref}`);
  return id;
}

// @unit git.resolve-range Turn a revision range into commit ids
// Both lookups ask the git binary on the host with the ref as an operand,
// never as an option. The refs themselves are screened by `parseRange`.
export async function resolveRange(
  host: Host,
  workdir: string,
  spec: string,
): Promise<ResolvedRange> {
  const range: DiffRange | null = parseRange(spec);
  if (!range) throw new PaneAdeError("not a valid revision range");

  const base = await commitOf(host, workdir, range.base);
  const head = range.head === null ? null : await commitOf(host, workdir, range.head);
  if (!range.mergeBase || head === null) return { base, head };

  const common = await git(host, workdir, ["merge-base", base, head]);
  if (!common) throw new PaneAdeError("the two revisions share no history");
  return { base: common, head };
}
