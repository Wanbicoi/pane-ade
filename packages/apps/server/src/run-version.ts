import { VERSION } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import { getSetting, type PaneAdeExecutor, setSetting } from "@pane-ade/db";
import { z } from "zod";

const LAST_RUN_KEY = "pane-ade.version.lastRun";
const UPGRADE_KEY = "pane-ade.version.upgrade";
const log = createLogger("server");

const upgradeSchema = z.object({ from: z.string(), to: z.string() });

// @unit server.record-run-version Remember the version this database runs, and say which ran before an upgrade
// Every run of a version that replaced an older one returns that older version, so the doctor,
// `server.info` and a toast can point at what changed until the next upgrade. A first install
// (no version recorded) and a downgrade return null.
export async function recordRunVersion(
  db: PaneAdeExecutor,
  version: string = VERSION,
): Promise<string | null> {
  // @call db.get-setting Read the version this database last ran
  const previous = await getSetting<unknown>(db, LAST_RUN_KEY, null);
  if (typeof previous === "string" && previous !== version) {
    // @call db.set-setting Record this version
    await setSetting(db, LAST_RUN_KEY, version);
    const upgraded = Bun.semver.order(previous, version) < 0;
    // @call db.set-setting Record the upgrade, or clear it after a downgrade
    await setSetting(db, UPGRADE_KEY, upgraded ? { from: previous, to: version } : null);
    if (upgraded)
      log.info(`upgraded from ${previous} to ${version}; the doctor lists what changed`);
  } else if (previous === null) {
    // @call db.set-setting Record this version
    await setSetting(db, LAST_RUN_KEY, version);
  }
  // @call db.get-setting Read the upgrade that brought this version, if any
  const upgrade = upgradeSchema.safeParse(await getSetting<unknown>(db, UPGRADE_KEY, null));
  return upgrade.success && upgrade.data.to === version ? upgrade.data.from : null;
}
