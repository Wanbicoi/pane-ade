import { spawnSync } from "node:child_process";

/**
 * The snapshot files as they stand on `main` (or the ref given) at the point this branch left it: the API a release
 * promised, which a branch edit cannot rewrite. The texts of the files `main` has are returned;
 * an empty list means `main` has none of them (the snapshot is new); undefined means git cannot
 * say (no repository, no `main`).
 */
export function snapshotsOnMain(
  repo: string,
  files: readonly string[],
  main = "main",
): string[] | undefined {
  const base = spawnSync("git", ["merge-base", "HEAD", main], { cwd: repo, encoding: "utf8" });
  if (base.status !== 0) return undefined;
  const texts: string[] = [];
  for (const file of files) {
    const shown = spawnSync("git", ["show", `${base.stdout.trim()}:${file}`], {
      cwd: repo,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (shown.status === 0) texts.push(shown.stdout);
  }
  return texts;
}
