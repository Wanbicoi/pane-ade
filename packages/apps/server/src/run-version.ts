import { VERSION } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import { getSetting, type PaneAdeExecutor, setSetting } from "@pane-ade/db";

const RUN_VERSION_KEY = "pane-ade.lastRunVersion";
const log = createLogger("server");

// @unit server.record-run-version Remember the version this database runs, and say which ran before an upgrade
// The first start of a new version returns the version before it, so the doctor, `server.info`
// and a toast can point at what changed; every other start returns null. A database that never
// recorded a version (a first install) is not an upgrade.
export async function recordRunVersion(
  db: PaneAdeExecutor,
  version: string = VERSION,
): Promise<string | null> {
  // @call db.get-setting Read the version this database last ran
  const previous = await getSetting<unknown>(db, RUN_VERSION_KEY, null);
  if (previous === version) return null;
  // @call db.set-setting Record this version
  await setSetting(db, RUN_VERSION_KEY, version);
  if (typeof previous !== "string") return null;
  log.info(`upgraded from ${previous} to ${version}; the doctor lists what changed`);
  return previous;
}
