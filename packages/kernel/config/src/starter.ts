import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import starter from "../starter/pane-ade.json" with { type: "text" };

// rules: TS-04 exception — TypeScript types a .json import as its object, but `with { type: "text" }` makes it the file text; remove when TypeScript types a text-attributed .json import as a string.
const STARTER = starter as unknown as string;

/** The folder a first run without a config file writes into: the home config folder. */
const HOME_CONFIG_DIR = join(homedir(), ".config/pane-ade");

// @unit config.write-starter Write the starter config on a first run
// The starter is the example config, which names the bundled themes, so a fresh install is
// styled with no copying. Never overwrites: an existing `config.json` is the user's. Returns the
// written path, or null when nothing was written.
export function writeStarterConfig(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.PANE_ADE_CONFIG) return null;
  const target = join(HOME_CONFIG_DIR, "config.json");
  if (existsSync(target)) return null;
  mkdirSync(HOME_CONFIG_DIR, { recursive: true });
  writeFileSync(target, STARTER);
  return target;
}
