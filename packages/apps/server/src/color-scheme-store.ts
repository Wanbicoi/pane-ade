import type { ConfigService } from "@pane-ade/config";
import { type ColorSchemeMode, isColorSchemeMode } from "@pane-ade/core";
import { getSetting, type PaneAdeExecutor, setSetting } from "@pane-ade/db";

const COLOR_SCHEME_KEY = "ui.colorScheme";

// @unit server.restore-color-scheme Restore the color mode the user last chose
// A stored value that is not a mode is ignored, so the config's default stands.
export async function restoreColorScheme(
  db: PaneAdeExecutor,
  configService: ConfigService,
): Promise<void> {
  // @call db.get-setting Read the stored mode
  const stored = await getSetting<unknown>(db, COLOR_SCHEME_KEY, null);
  // @call config.set-color-scheme Apply it before any client connects
  configService.setColorScheme(isColorSchemeMode(stored) ? stored : null);
}

// @unit server.save-color-scheme Store the chosen color mode and push it to every client
export async function saveColorScheme(
  db: PaneAdeExecutor,
  configService: ConfigService,
  mode: ColorSchemeMode,
): Promise<void> {
  // @call db.set-setting Store the mode
  await setSetting(db, COLOR_SCHEME_KEY, mode);
  // @call config.set-color-scheme Push the mode as the config's colorScheme
  configService.setColorScheme(mode);
}
