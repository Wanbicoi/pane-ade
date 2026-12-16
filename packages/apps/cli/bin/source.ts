import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PaneAdeError } from "@pane-ade/core";
import { z } from "zod";

/** The repository folders `pane-ade ref source` writes: the code and its docs. */
const SOURCE_ROOTS = ["packages", "docs"] as const;

const archiveSchema = z.record(z.string(), z.string());

/** Where the compiled binary keeps its source archive; null when pane-ade runs from the repository. */
export const embeddedSource: { archive: string | null } = { archive: null };

// @unit cli.source-pack Pack the repository's tracked code and docs into one archive
// The archive is gzipped JSON of path to base64 content, so a text or binary file round-trips
// and the binary carries one file instead of one per source file.
export function packSource(repo: string): Uint8Array {
  const listed = spawnSync("git", ["ls-files", "-z", ...SOURCE_ROOTS], { cwd: repo });
  if (listed.status !== 0) {
    throw new PaneAdeError(`git ls-files failed in ${repo}: ${listed.stderr.toString().trim()}`);
  }
  const files: Record<string, string> = {};
  for (const path of listed.stdout.toString().split("\0")) {
    if (path === "" || !existsSync(join(repo, path))) continue;
    files[path] = readFileSync(join(repo, path)).toString("base64");
  }
  return Bun.gzipSync(Buffer.from(JSON.stringify(files)));
}

// @unit cli.source-write Write this build's source into an empty folder
// The compiled binary reads the archive it carries; run from the repository, it packs the
// repository, so the command answers the same in both. The folder must be new or empty, so a
// re-export after an upgrade never mixes two versions.
export async function writeSource(destination: string, repo: string): Promise<number> {
  const root = resolve(destination);
  if (existsSync(root) && readdirSync(root).length > 0) {
    throw new PaneAdeError(`${root} is not empty; pick a new folder`);
  }
  const packed = embeddedSource.archive
    ? await Bun.file(embeddedSource.archive).bytes()
    : packSource(repo);
  const files = archiveSchema.parse(
    JSON.parse(Buffer.from(Bun.gunzipSync(new Uint8Array(packed))).toString()),
  );
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(content, "base64"));
  }
  return Object.keys(files).length;
}
