import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isJsonObject, mergeConfig } from "@pane-ade/core";
import { errorMessage } from "@pane-ade/sdk";
import type { ConfigSchema } from "@pane-ade/sdk/server";

/** The file a user pane keeps its own config in, at the top of its folder. */
export const PANE_CONFIG_FILE = "pane-ade.json";

/** The personal file over `PANE_CONFIG_FILE`, never shared with the pane's other files. */
export const PANE_LOCAL_CONFIG_FILE = "pane-ade.local.json";

// @unit loader.read-pane-config Read a user pane's own config file
// The file sits in the pane's folder and holds the object the pane's `config`
// schema validates; the schema's defaults are applied. `pane-ade.local.json` in the same
// folder merges over it with the main config's rule: objects key by key, arrays and scalars
// replace. No file means no section, so the pane reports what is missing itself. A file that
// is not JSON, or fails the schema, throws: the caller skips the pane at load, or keeps the
// last good section on a reload.
export function readPaneConfig(dir: string, schema: ConfigSchema | undefined): unknown {
  const shared = readJsonObject(dir, PANE_CONFIG_FILE);
  const local = readJsonObject(dir, PANE_LOCAL_CONFIG_FILE);
  if (shared === undefined && local === undefined) return undefined;
  if (!schema) {
    const present = shared === undefined ? PANE_LOCAL_CONFIG_FILE : PANE_CONFIG_FILE;
    throw new Error(`${present} is present, but the pane declares no \`config\` schema`);
  }
  const parsed = schema.safeParse(mergeConfig(shared ?? {}, local ?? {}));
  if (!parsed.success) {
    throw new Error("the pane's config does not match its config schema");
  }
  return parsed.data;
}

function readJsonObject(dir: string, name: string): Record<string, unknown> | undefined {
  const file = join(dir, name);
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${name} is not valid JSON: ${errorMessage(error)}`);
  }
  if (!isJsonObject(raw)) throw new Error(`${name} must hold a JSON object`);
  return raw;
}
