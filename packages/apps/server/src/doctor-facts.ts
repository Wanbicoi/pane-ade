/// <reference path="./text-modules.d.ts" />
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ConfigService } from "@pane-ade/config";
import { themeReport } from "@pane-ade/config";
import type { PaneAdeConfig } from "@pane-ade/core";
import { commitsSinceRelease, parseChangelog, renderChanges } from "@pane-ade/core/changelog";
import { localConfigPath } from "@pane-ade/core/config";
import { diagnosticsLogPath } from "@pane-ade/loader";
import type { DoctorFacts } from "@pane-ade/protocol";
import changelogText from "../../../../CHANGELOG.md" with { type: "text" };

/** The checkout this server runs from: `packages/apps/server/src` is four folders below it. */
const CHECKOUT = join(import.meta.dir, "..", "..", "..", "..");
const RELEASES_SHOWN = 5;
const UNRELEASED_COMMITS = 50;

type Build = DoctorFacts["build"];
type Release = DoctorFacts["changelog"][number];

// NOTE: An answer of undefined means "no answer here": the tool is missing, this is not a source
// checkout, or it refused (no tag yet). The build line and the unreleased list are
// conveniences, so they are simply left out, and nothing the user must act on hides here.
async function inCheckout(args: readonly string[]): Promise<string | undefined> {
  try {
    const child = Bun.spawn(["git", ...args], { cwd: CHECKOUT, stdout: "pipe", stderr: "ignore" });
    const output = await new Response(child.stdout).text();
    return (await child.exited) === 0 ? output.trim() : undefined;
  } catch {
    return undefined;
  }
}

// @unit server.read-build Say which commit the server runs from
// Null outside a source checkout, so an installed copy simply shows no build line.
async function readBuild(): Promise<Build> {
  const [describe, commit] = await Promise.all([
    inCheckout(["describe", "--tags", "--always", "--dirty"]),
    inCheckout(["rev-parse", "--short", "HEAD"]),
  ]);
  if (describe === undefined || commit === undefined) return null;
  return { describe, commit, dirty: describe.endsWith("-dirty") };
}

// @unit server.read-unreleased List what changed since the last release, or lately when there is none
// A user sees the changes made now and not only the ones a release already recorded.
async function readUnreleased(): Promise<Release | undefined> {
  // @call core.commits-since-release List the commits since the newest release tag
  const { since, messages } = await commitsSinceRelease(inCheckout, UNRELEASED_COMMITS);
  if (messages.length === 0) return undefined;
  return {
    version: "Unreleased",
    date: since === undefined ? `latest ${messages.length} commits` : `since ${since}`,
    // @call core.render-changes Group the commits into features, fixes and the rest
    body: renderChanges(messages),
  };
}

// @unit server.read-changelog Read the released entries from the changelog the program carries
// The build embeds CHANGELOG.md, so an installed binary shows the notes of its own release
// and the ones before it, with no source checkout. After an upgrade it lists every release
// since the version before it, so no migration step is cut off; otherwise the newest few.
/** @public Asserted by the doctor-facts tests. */
export function releasesSince(changelog: string, upgradedFrom: string | null): Release[] {
  // @call core.parse-changelog Read the releases back out of the changelog, newest first
  const releases = parseChangelog(changelog);
  const since =
    upgradedFrom === null ? -1 : releases.findIndex((release) => release.version === upgradedFrom);
  return releases.slice(0, Math.max(since, RELEASES_SHOWN));
}

// NOTE: A file that does not exist yet is normal; any other failure (permissions, a bad path) is
// the very thing the doctor is for, so it is reported and never mistaken for "not created".
function readDatabase(config: PaneAdeConfig): DoctorFacts["database"] {
  try {
    return { bytes: statSync(config.database).size, error: null };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { bytes: null, error: null };
    }
    return { bytes: null, error: error instanceof Error ? error.message : String(error) };
  }
}

interface DoctorSources {
  config: PaneAdeConfig;
  configService: Pick<ConfigService, "status">;
  /** The version before an upgrade to this one, or null. */
  upgradedFrom: string | null;
}

// @unit server.read-doctor-facts Collect the doctor's facts from the running process
// Read when asked, so a config edit or a pane reload shows on the next look.
export async function readDoctorFacts({
  config,
  configService,
  upgradedFrom,
}: DoctorSources): Promise<DoctorFacts> {
  const localPath = localConfigPath(config.configDir);
  // NOTE: The two lookups share no state, so they run together.
  const [build, unreleased] = await Promise.all([
    // @call server.read-build Say which commit the server runs from
    readBuild(),
    // @call server.read-unreleased List what changed since the last release
    readUnreleased(),
  ]);
  return {
    build,
    // @call server.read-changelog List the releases since the upgrade, or the newest few
    changelog: [...(unreleased ? [unreleased] : []), ...releasesSince(changelogText, upgradedFrom)],
    // @call config.status Say whether the last config load took effect
    config: { ...configService.status(), localPath, localExists: existsSync(localPath) },
    database: readDatabase(config),
    // @call config.theme-report List every configured theme, which are active and whether their files exist
    themes: themeReport(config),
    logFile: diagnosticsLogPath(config.configDir),
  };
}
