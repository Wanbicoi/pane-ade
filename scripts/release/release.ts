// Cut a release: bump the version, write the changelog entry, commit and tag.
// `bun run release <patch|minor|major|x.y.z> [--dry-run]`. The entry is the
// conventional commits since the previous `v*` tag, or since the start when there is none;
// a `BREAKING CHANGE: <what to do>` footer puts its migration step under Breaking changes.
// The root package.json is the one place the version lives. Nothing is pushed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commitsSinceRelease, renderEntry } from "@pane-ade/core/changelog";
import { runCaptured, runCommand } from "../lib/process.ts";
import { CHANGELOG_HEADER, nextVersion, prependEntry, VERSION_PATTERN } from "./changelog.ts";

const root = join(import.meta.dir, "..", "..");
const packagePath = join(root, "package.json");
const changelogPath = join(root, "CHANGELOG.md");

async function git(...args: string[]): Promise<string> {
  const run = await runCaptured(["git", ...args], { cwd: root });
  if (!run.ok) throw new Error(`git ${args.join(" ")} failed: ${run.stderr.trim()}`);
  return run.stdout.trim();
}

/** NOTE: An undefined answer is a refusal, such as "no tag yet"; the callers decide what it means. */
async function tryGit(args: readonly string[]): Promise<string | undefined> {
  const run = await runCaptured(["git", ...args], { cwd: root });
  return run.ok ? run.stdout.trim() : undefined;
}

function readVersion(text: string): string {
  const version = new RegExp(`"version": "(${VERSION_PATTERN})"`).exec(text)?.[1];
  if (version === undefined) throw new Error("package.json has no x.y.z version");
  return version;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const bump = args.find((arg) => !arg.startsWith("--"));
  if (bump === undefined)
    throw new Error("usage: bun run release <patch|minor|major|x.y.z> [--dry-run]");

  const packageText = readFileSync(packagePath, "utf8");
  const version = nextVersion(readVersion(packageText), bump);
  const tag = `v${version}`;
  if ((await git("tag", "--list", tag)) !== "") throw new Error(`tag ${tag} already exists`);
  if (!dryRun && (await git("status", "--porcelain")) !== "") {
    throw new Error("the working tree has changes; commit or stash them before a release");
  }

  const { since, messages } = await commitsSinceRelease(tryGit);
  // NOTE: A failed lookup and an empty range look alike here; neither is worth a release.
  if (messages.length === 0) throw new Error("there are no commits to release");
  const entry = renderEntry({ version, date: new Date().toISOString().slice(0, 10), messages });

  if (dryRun) {
    console.log(`${tag} (since ${since ?? "the first commit"})\n\n${entry}`);
    return;
  }
  const existing = existsSync(changelogPath)
    ? readFileSync(changelogPath, "utf8")
    : CHANGELOG_HEADER;
  writeFileSync(changelogPath, prependEntry(existing, entry));
  writeFileSync(
    packagePath,
    packageText.replace(new RegExp(`"version": "${VERSION_PATTERN}"`), `"version": "${version}"`),
  );
  await runCommand(["git", "add", "package.json", "CHANGELOG.md"], { cwd: root });
  await runCommand(["git", "commit", "-m", `chore(release): ${tag}`], { cwd: root });
  await runCommand(["git", "tag", "-a", tag, "-m", tag], { cwd: root });
  console.log(`released ${tag}; push with: git push origin main ${tag}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
