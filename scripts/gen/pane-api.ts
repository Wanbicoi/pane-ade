#!/usr/bin/env bun
/**
 * The pane API snapshot (`packages/sdk/pane-api/`, one file per import path): what a pane can
 * import from `@pane-ade/sdk` and `@pane-ade/ui`, taken at the contract version `CONTRACT_VERSION`
 * names. The surface is held to the snapshot `main` has: a removed or changed export needs a new
 * major, an added one a new minor, and without the bump the run fails in both modes. Otherwise the
 * run writes the snapshot, or with `--check` fails when it is out of date. When `main` has no
 * snapshot, or wrote it in another format, there is nothing to hold the surface to.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTRACT_VERSION } from "../../packages/sdk/src/shared/manifest.ts";
import { snapshotsOnMain } from "./pane-api-baseline.ts";
import {
  bumpSatisfied,
  type Change,
  diffSurface,
  formatVersion,
  parseSnapshot,
  renderSnapshot,
  requiredBump,
  SNAPSHOT_FORMAT,
  snapshotFileName,
} from "./pane-api-diff.ts";
import { paneSurface } from "./pane-api-surface.ts";

const ROOT = join(import.meta.dir, "../..");
const DIRECTORY = "packages/sdk/pane-api";
const CHECK = process.argv.includes("--check");
/** The ref whose snapshot the surface is held to; `--against <ref>` replaces `main`. */
const AGAINST_AT = process.argv.indexOf("--against");
const AGAINST = AGAINST_AT === -1 ? "main" : (process.argv[AGAINST_AT + 1] ?? "main");
const LISTED = 12;

function list(title: string, keys: readonly string[]): string[] {
  if (keys.length === 0) return [];
  const shown = keys.slice(0, LISTED).map((key) => `    ${key}`);
  const more = keys.length > LISTED ? [`    … and ${keys.length - LISTED} more`] : [];
  return [`  ${title}:`, ...shown, ...more];
}

function explain(change: Change, need: "major" | "minor", then: typeof CONTRACT_VERSION): string {
  const target = need === "major" ? `${then.major + 1}.0` : `${then.major}.${then.minor + 1}`;
  return [
    `[pane-api] the pane API changed since contract ${formatVersion(then)}, and CONTRACT_VERSION is ${formatVersion(CONTRACT_VERSION)}:`,
    ...list("removed", change.removed),
    ...list("changed", change.changed),
    ...list("extended", change.extended),
    ...list("added", change.added),
    `  A ${need} bump is needed: set CONTRACT_VERSION in packages/sdk/src/shared/manifest.ts to at least ${target}, then run \`bun run fix\`.`,
  ].join("\n");
}

const surface = paneSurface();
const rendered = renderSnapshot({ contract: CONTRACT_VERSION, format: SNAPSHOT_FORMAT, surface });
const files = Object.entries(rendered).map(([entry, text]) => ({
  relative: `${DIRECTORY}/${snapshotFileName(entry)}`,
  text,
}));

/** The snapshot the surface is held to, or null when there is none to hold it to. */
function baseline(): ReturnType<typeof parseSnapshot> {
  const onMain = snapshotsOnMain(
    ROOT,
    files.map((file) => file.relative),
    AGAINST,
  );
  const texts =
    onMain ??
    files.flatMap((file) =>
      existsSync(join(ROOT, file.relative))
        ? [readFileSync(join(ROOT, file.relative), "utf8")]
        : [],
    );
  if (texts.length === 0) return null;
  const parsed = parseSnapshot(texts);
  if (parsed === null) {
    console.error(`[pane-api] the snapshot on main (${DIRECTORY}) cannot be read`);
    process.exit(1);
  }
  return parsed;
}

const previous = baseline();
if (previous && previous.format === SNAPSHOT_FORMAT) {
  const change = diffSurface(previous.surface, surface);
  const need = requiredBump(change);
  if (need !== null && !bumpSatisfied(previous.contract, CONTRACT_VERSION, need)) {
    console.error(explain(change, need, previous.contract));
    process.exit(1);
  }
}

const stale = files.filter((file) => {
  const path = join(ROOT, file.relative);
  return !existsSync(path) || readFileSync(path, "utf8") !== file.text;
});
if (stale.length === 0) process.exit(0);
if (CHECK) {
  console.error(`[pane-api] ${DIRECTORY}/ is out of date: run \`bun run fix\``);
  process.exit(1);
}
mkdirSync(join(ROOT, DIRECTORY), { recursive: true });
for (const file of stale) writeFileSync(join(ROOT, file.relative), file.text);
console.log(
  `[pane-api] wrote ${stale.length} file(s) in ${DIRECTORY}/ (contract ${formatVersion(CONTRACT_VERSION)})`,
);
