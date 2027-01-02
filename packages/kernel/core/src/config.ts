import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "pathe";
import { z } from "zod";
import type { CommandRegistry } from "./commands.ts";
import { describeSectionIssue } from "./config-value.ts";
import { errorMessage, PaneAdeError } from "./errors.ts";
import { type KeyBindingInput, type KeymapConfig, validateKeymap } from "./keymap.ts";
import { isJsonObject, mergeConfig } from "./merge-config.ts";
import { resolveUserCommands, userCommandsConfigSchema } from "./user-command-config.ts";

export interface ConfigSection<T = unknown> {
  readonly key: string;
  /**
   * Parse the section's raw value, which is `undefined` when the config does not
   * mention it: the schema supplies the default, or the section is invalid.
   */
  parse(raw: unknown): T | null;
  describe?(raw: unknown): string | null;
  /**
   * NOTE: The schema `parse` runs, kept so tools can read it (the config docs
   * generator reads each key's description). Typed `unknown` because a manifest
   * section may carry any schema that has `safeParse`.
   */
  readonly schema?: unknown;
  /**
   * What a workspace config may not set in this section: `true` for all of it, or the
   * names of its keys that stay global. Unset, a workspace may override the whole section.
   */
  readonly globalOnly?: true | readonly string[];
}

/** A config file merged over the global config, named by `source` in errors. */
export interface ConfigLayer {
  readonly raw: Record<string, unknown>;
  readonly source: string;
}

export interface PaneAdeConfig {
  port: number;
  host: string;
  /** Extra browser origins the server accepts besides loopback; empty by default. */
  allowedOrigins: string[];
  /** Required from a non-loopback client once set; empty means no token is asked for. */
  accessToken: string;
  database: string;
  keymap: KeymapConfig;
  sections: Record<string, unknown>;
  configDir: string;
  configPath: string | null;
}

const USER_COMMANDS_KEY = "userCommands";

const CONFIG_DEFAULTS: Omit<PaneAdeConfig, "keymap" | "sections" | "configDir" | "configPath"> = {
  port: 4780,
  host: "127.0.0.1",
  allowedOrigins: [],
  accessToken: "",
  database: "~/.local/state/pane-ade/pane-ade.db",
};

export interface ConfigOverrides {
  port?: string | number;
  host?: string;
  database?: string;
}

export interface LoadConfigOptions {
  commands: CommandRegistry;
  keymapDefaults?: Record<string, KeyBindingInput>;
  sections?: Record<string, ConfigSection>;
  path?: string;
  cwd?: string;
  env?: Record<string, string | undefined>;
  overrides?: ConfigOverrides;
  /** Workspace config files merged over the global config, in order; each is checked first. */
  workspaceLayers?: readonly ConfigLayer[];
}

function isOrigin(value: string): boolean {
  // NOTE: `new URL` accepts `*` in a host, but an origin here is exact, never a pattern.
  if (value.includes("*")) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.origin === value;
  } catch {
    return false;
  }
}

const configSchema = z.object({
  port: z.number().int().min(1).max(65535),
  host: z.string().min(1),
  allowedOrigins: z
    .array(
      z.string().refine(isOrigin, {
        message: 'expected an exact http or https origin such as "http://10.0.0.23:4780"',
      }),
    )
    .meta({
      description:
        "Browser origins the server accepts besides loopback, each an exact `http://host:port` or `https://host` with no path (a wildcard is not allowed). Needed to open the server from another device, such as a phone at `http://10.0.0.23:4780` or a Tailscale address at `https://machine.tailnet.ts.net`, together with `host` set to `0.0.0.0`. Empty by default; every listed origin gets full control of your terminals.",
    }),
  accessToken: z
    .string()
    .meta({
      description:
        "Token a device outside this machine must present before it can use the server: open `http://host:port/?token=<token>` once, and the browser keeps it in a cookie. Loopback clients never need it. Empty means no token is asked for, so set one before the host is not loopback.",
    })
    .default(""),
  database: z.string().min(1),
  keymap: z.unknown().optional(),
});
function describeConfigIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys" && issue.keys?.[0]) {
    return `unknown config key "${issue.keys[0]}" in pane-ade.json`;
  }
  if (issue.code === "invalid_type" || issue.code === "invalid_value") {
    return `invalid config "${issue.path.join(".")}": ${issue.message}`;
  }
  return `config "${issue.path.join(".")}" is invalid: ${issue.message}`;
}

interface SchemaLike<T = unknown> {
  safeParse(raw: unknown): { success: true; data: T } | { success: false };
}

// @unit core.schema-config-section Build a config section from a schema that only exposes `safeParse`
// Manifest sections may carry any schema (the SDK type is not zod).
// Without issue detail the describe is one generic message; the zod variant
// below adds the failing path.
export function schemaConfigSection<T>(options: {
  readonly key: string;
  readonly schema: SchemaLike<T>;
  readonly globalOnly?: true | readonly string[];
}): ConfigSection<T> {
  const { key, schema, globalOnly } = options;
  return {
    key,
    schema,
    ...(globalOnly ? { globalOnly } : {}),
    parse(raw) {
      const result = schema.safeParse(raw);
      return result.success ? result.data : null;
    },
    describe: () => `config "${key}" is invalid`,
  };
}

// @unit core.zod-config-section Derive a config section's parse and describe from one zod schema
// `parse` returns the schema output or null; `describe` names the first
// failing path, so the two can never drift apart. A custom issue whose params
// carry `absolute: true` already holds its full message and is not prefixed.
export function zodConfigSection<S extends z.ZodType>(options: {
  readonly key: string;
  readonly schema: S;
  readonly globalOnly?: true | readonly string[];
}): ConfigSection<z.output<S>> {
  const { key, schema } = options;
  return {
    ...schemaConfigSection(options),
    describe(raw) {
      const result = schema.safeParse(raw);
      if (result.success) return null;
      const issue = result.error.issues[0];
      if (!issue) return `config "${key}" is invalid`;
      return describeSectionIssue(key, issue);
    },
  };
}

// @unit core.expand-tilde Expand a leading tilde
export function expandTilde(p: string): string {
  if (p === "~") return homedir();
  return p.startsWith("~/") ? join(homedir(), p.slice(2)) : p;
}

// @unit core.parse-config-text Parse the text of a JSON config file
// The workspace config is read through its host, so parsing is apart from reading.
export function parseConfigText(text: string, path: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new PaneAdeError(`invalid config file ${path}: ${errorMessage(error)}`);
  }
  if (!isJsonObject(parsed)) {
    throw new PaneAdeError(`invalid config file ${path}: expected a JSON object`);
  }
  return parsed;
}

// @unit core.read-json-file Read a JSON config file
function readJsonFile(path: string): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new PaneAdeError(`cannot read config file ${path}: ${errorMessage(error)}`);
  }
  // @call core.parse-config-text Parse the file
  return parseConfigText(text, path);
}

const PLATFORM_KEYS = new Set(Object.keys(configSchema.shape));

// @unit core.check-workspace-layer Refuse the keys a workspace config may not set
// The server keys (port, host, database, allowedOrigins) and every section key its
// section marks `globalOnly` serve all workspaces at once, so one workspace cannot
// change them. An unknown key is left to validation, which names it.
function checkWorkspaceLayer(layer: ConfigLayer, sections: Record<string, ConfigSection>): void {
  const refuse = (key: string): never => {
    throw new PaneAdeError(`config key "${key}" is global and cannot be set in ${layer.source}`);
  };
  for (const [key, value] of Object.entries(layer.raw)) {
    if (PLATFORM_KEYS.has(key) && key !== "keymap") refuse(key);
    const globalOnly = Object.hasOwn(sections, key) ? sections[key]?.globalOnly : undefined;
    if (globalOnly === true) refuse(key);
    if (!Array.isArray(globalOnly) || !isJsonObject(value)) continue;
    for (const inner of globalOnly) {
      if (Object.hasOwn(value, inner)) refuse(`${key}.${inner}`);
    }
  }
}

// @unit core.validate-config Validate the config schema
// Rejects unknown root keys, then validates each registered pane
// section through its own parser.
function validate(
  raw: Record<string, unknown>,
  registry: CommandRegistry,
  keymapDefaults: Record<string, KeyBindingInput>,
  sections: Record<string, ConfigSection>,
): Omit<PaneAdeConfig, "configDir" | "configPath"> {
  for (const [registryKey, section] of Object.entries(sections)) {
    if (registryKey !== section.key) {
      throw new PaneAdeError(
        `config section registry key "${registryKey}" must match its section key "${section.key}"`,
      );
    }
  }
  for (const key of Object.keys(raw)) {
    if (PLATFORM_KEYS.has(key)) continue;
    if (Object.hasOwn(sections, key)) continue;
    throw new PaneAdeError(`unknown config key "${key}" in pane-ade.json`);
  }
  const parsed = configSchema.safeParse({ ...CONFIG_DEFAULTS, ...raw });
  if (!parsed.success) {
    throw new PaneAdeError(parsed.error.issues.map(describeConfigIssue).join("; "));
  }
  const config = parsed.data;
  const sectionValues: Record<string, unknown> = {};
  for (const section of Object.values(sections)) {
    const rawValue = raw[section.key];
    const value = section.parse(rawValue);
    if (value === null) {
      const detail = section.describe?.(rawValue);
      throw new PaneAdeError(detail ?? `config "${section.key}" is invalid`);
    }
    sectionValues[section.key] = value;
  }
  // @call core.resolve-user-commands Keep the user commands that can run
  const declared = userCommandsConfigSchema.safeParse(sectionValues[USER_COMMANDS_KEY]);
  const userCommands = resolveUserCommands(declared.success ? declared.data : [], registry);
  if (Object.hasOwn(sectionValues, USER_COMMANDS_KEY)) {
    sectionValues[USER_COMMANDS_KEY] = userCommands.commands;
  }
  // NOTE: A keymap binding may name a user command, so it is checked against both.
  const known = new Set(userCommands.commands.map((command) => command.id));
  const bindable: CommandRegistry = {
    commands: registry.commands,
    isCommandId: (id) => known.has(id) || registry.isCommandId(id),
    validateArgs: (id, args) => (known.has(id) ? undefined : registry.validateArgs(id, args)),
  };
  // @call core.validate-keymap Validate keymap
  const { keymap, warnings } = validateKeymap(raw.keymap, bindable, keymapDefaults);
  for (const warning of [...userCommands.warnings, ...warnings]) {
    console.warn(`[pane-ade:config] ${warning}`);
  }

  return {
    ...config,
    database: isAbsolute(config.database) ? config.database : expandTilde(config.database),
    keymap,
    sections: sectionValues,
  };
}

// @unit core.parse-port Parse and validate a port override
// Accepts a digit string or a number and rejects anything that is not
// an integer in the valid TCP port range.
function parsePort(value: string | number): number {
  const text = typeof value === "string" ? value.trim() : String(value);
  const port = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PaneAdeError(`invalid port "${value}": expected an integer from 1 to 65535`);
  }
  return port;
}

export interface RawConfig {
  raw: Record<string, unknown>;
  /** The file the config came from, or null when none exists. */
  path: string | null;
  /** The folder the config lives in: user-owned files (CSS, user panes) resolve here. */
  dir: string;
}

type RawConfigOptions = Pick<LoadConfigOptions, "path" | "cwd" | "env">;

const LOCAL_CONFIG_FILE = "pane-ade.local.json";

export function localConfigPath(dir: string): string {
  return join(dir, LOCAL_CONFIG_FILE);
}

/** The workspace config files in a workspace root, in merge order: the shared one, then the local one. */
export const WORKSPACE_CONFIG_FILES: readonly string[] = ["pane-ade.json", LOCAL_CONFIG_FILE];

// @unit core.merge-local-config Merge the local config file over the config file
// The local file sits in the config folder and is optional; it never merges onto itself.
function layerLocalConfig(found: RawConfig): RawConfig {
  const path = localConfigPath(found.dir);
  if (path === found.path || !existsSync(path)) return found;
  // @call core.read-json-file Read local config file
  return { ...found, raw: mergeConfig(found.raw, readJsonFile(path)) };
}

// @unit core.read-raw-config Locate and read the config file without validating it
// Resolution order: explicit path, PANE_ADE_CONFIG, then ~/.config/pane-ade/config.json;
// `pane-ade.local.json` in that folder is merged over it. A `pane-ade.json` in the
// working directory is not looked up: in a workspace root it is that workspace's config. Callers that must act before validation (the pane loader reads
// `userPanes` first) use this; `loadConfig` builds on it.
export function readRawConfig({
  path: explicitPath,
  cwd = process.cwd(),
  env = process.env,
}: RawConfigOptions = {}): RawConfig {
  const resolveInput = (path: string): string => (isAbsolute(path) ? path : resolve(cwd, path));
  const explicit = explicitPath ? resolveInput(explicitPath) : undefined;
  if (explicit && !existsSync(explicit)) {
    throw new PaneAdeError(`config file not found: ${explicit}`);
  }

  const homeConfigDir = join(homedir(), ".config/pane-ade");
  const candidates = [
    explicit,
    env.PANE_ADE_CONFIG ? resolveInput(env.PANE_ADE_CONFIG) : undefined,
    join(homeConfigDir, "config.json"),
  ].filter((path): path is string => typeof path === "string" && path.length > 0);

  // With no file the config folder is still the home one, never the working directory: a program
  // run from any folder (a download, a checkout) must not write user panes and types into it.
  let found: RawConfig = { raw: {}, path: null, dir: homeConfigDir };
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    // @call core.read-json-file Read config file
    found = { raw: readJsonFile(path), path, dir: dirname(path) };
    break;
  }
  // @call core.merge-local-config Layer the local config file
  return layerLocalConfig(found);
}

// @unit core.load-config Resolve and validate configuration
export function loadConfig({
  commands,
  keymapDefaults = {},
  sections = {},
  path,
  cwd = process.cwd(),
  env = process.env,
  overrides,
  workspaceLayers = [],
}: LoadConfigOptions): PaneAdeConfig {
  // @call core.read-raw-config Read the config file and its local config
  const found = readRawConfig({ path, cwd, env });
  let raw = found.raw;
  for (const layer of workspaceLayers) {
    // @call core.check-workspace-layer Refuse global keys in the workspace config
    checkWorkspaceLayer(layer, sections);
    raw = mergeConfig(raw, layer.raw);
  }

  if (env.PANE_ADE_PORT) {
    // @call core.parse-port Validate env port
    raw.port = parsePort(env.PANE_ADE_PORT);
  }
  if (env.PANE_ADE_HOST) raw.host = env.PANE_ADE_HOST;
  if (env.PANE_ADE_DB) raw.database = env.PANE_ADE_DB;

  if (overrides?.port !== undefined) {
    // @call core.parse-port Validate CLI port
    raw.port = parsePort(overrides.port);
  }
  if (overrides?.host !== undefined) raw.host = overrides.host;
  if (overrides?.database !== undefined) raw.database = overrides.database;

  // @call core.validate-config Validate config
  const validated = validate(raw, commands, keymapDefaults, sections);
  return {
    ...validated,
    configDir: found.dir,
    configPath: found.path,
  };
}
