/// <reference path="./text-modules.d.ts" />
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ConfigService } from "@pane-ade/config";
import { themeReport } from "@pane-ade/config";
import { errorMessage, isJsonObject, type PaneAdeConfig } from "@pane-ade/core";
import { commitsSinceRelease, parseChangelog, renderChanges } from "@pane-ade/core/changelog";
import { localConfigPath } from "@pane-ade/core/config";
import {
  diagnosticsLogPath,
  PANE_CONFIG_FILE,
  PANE_LOCAL_CONFIG_FILE,
  panesDir,
} from "@pane-ade/loader";
import type { ConfigFile, DoctorFacts } from "@pane-ade/protocol";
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

// @unit server.read-config-file Say whether one config file exists and holds a JSON object
// A missing file is normal; a file that does not parse is what the doctor is for, so it is named.
function inspectConfigFile(path: string): Pick<ConfigFile, "exists" | "error" | "loaded"> {
  if (!existsSync(path)) return { exists: false, error: null, loaded: false };
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isJsonObject(raw)) return { exists: true, error: "not a JSON object", loaded: false };
    return { exists: true, error: null, loaded: true };
  } catch (error) {
    return { exists: true, error: errorMessage(error), loaded: false };
  }
}

function configFile(kind: ConfigFile["kind"], pane: string | null, path: string): ConfigFile {
  return { kind, pane, path, ...inspectConfigFile(path) };
}

// @unit server.read-config-files List every config file the server reads and whether its content is in effect
// The main config, the local override, the active workspace's files, and each user pane's own
// pair of files. Paths and states only: the contents stay out of the report.
function readConfigFiles(
  config: PaneAdeConfig,
  configService: Pick<ConfigService, "workspaceFiles">,
): ConfigFile[] {
  const localPath = localConfigPath(config.configDir);
  const files: ConfigFile[] = [];
  // @call server.read-config-file Say whether one config file exists and holds a JSON object
  if (config.configPath) files.push(configFile("config", null, config.configPath));
  if (localPath !== config.configPath) files.push(configFile("local", null, localPath));
  // @call config.workspace-files Name the active workspace's config files and say which of them loaded
  for (const file of configService.workspaceFiles()) {
    files.push({
      kind: "workspace",
      pane: null,
      path: file.path,
      exists: file.loaded,
      error: file.error,
      loaded: file.loaded,
    });
  }
  const root = panesDir(config.configDir);
  if (existsSync(root)) {
    for (const folder of readdirSync(root, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      for (const name of [PANE_CONFIG_FILE, PANE_LOCAL_CONFIG_FILE]) {
        files.push(configFile("pane", folder.name, join(root, folder.name, name)));
      }
    }
  }
  return files;
}

interface DoctorSources {
  config: PaneAdeConfig;
  configService: Pick<ConfigService, "status" | "workspaceFiles">;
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
    // @call server.read-config-files List every config file the server reads and whether its content is in effect
    configFiles: readConfigFiles(config, configService),
    // @call config.theme-report List every configured theme, which are active and whether their files exist
    themes: themeReport(config),
    logFile: diagnosticsLogPath(config.configDir),
  };
}
