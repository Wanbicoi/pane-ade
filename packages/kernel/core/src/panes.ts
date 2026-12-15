import { z } from "zod";
import { describeZodIssue } from "./config-value.ts";
import { PaneAdeError } from "./errors.ts";
import type { PaneDefinition } from "./types.ts";

export type PaneRegistry = Record<string, PaneDefinition>;

const emptyPaneConfigSchema = z.strictObject({});

type EmptyPaneConfig = z.infer<typeof emptyPaneConfigSchema>;

type PaneDefinitionOptions = Pick<
  PaneDefinition<string, unknown>,
  "floatSize" | "defaultFloating" | "singleton" | "traits"
>;

// @unit core.parse-with-schema Parse a raw value with a config schema, or null when it is invalid
// The single place a pane or bar entry `configSchema` is applied.
export function parseWithSchema<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  const result = schema.safeParse(raw);
  return result.success ? result.data : null;
}

// @unit core.parse-pane-config Parse a pane config a pane reads, falling back to its default
// The read-side twin of `parsePaneConfigWith`: a pane parses its own
// persisted config with its definition, and an invalid value keeps the pane
// usable with the definition default.
export function parsePaneConfig<TConfig>(
  definition: PaneDefinition<string, TConfig>,
  raw: unknown,
): TConfig {
  return parseWithSchema(definition.configSchema, raw) ?? definition.defaultConfig;
}

export function emptyPaneDefinition<TType extends string>(
  type: TType,
  options: PaneDefinitionOptions = {},
): PaneDefinition<TType, EmptyPaneConfig> {
  return {
    type,
    defaultConfig: {},
    configSchema: emptyPaneConfigSchema,
    ...options,
  };
}

// @unit core.is-pane-type-in Check a value against an injected pane registry
export function isPaneTypeIn(registry: PaneRegistry, value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(registry, value);
}

function decodeConfig(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  if (raw.trim() === "") return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

// @unit core.parse-pane-config-with Validate a pane config for a write
// Missing config falls back to the definition default; a malformed
// value is an error, so a write never persists a silent default. Reads use
// the tolerant `readPaneConfigWith`.
export function parsePaneConfigWith(registry: PaneRegistry, type: string, raw: unknown): unknown {
  const definition = registry[type];
  if (!definition) throw new PaneAdeError(`unknown pane type: ${type}`);
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    return definition.defaultConfig;
  }
  const value = typeof raw === "string" ? parseConfigJson(raw, type) : raw;
  const result = definition.configSchema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const detail = issue ? describeZodIssue(issue) : "invalid";
  throw new PaneAdeError(`invalid config for pane type "${type}": ${detail}`);
}

function parseConfigJson(raw: string, type: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new PaneAdeError(`invalid config for pane type "${type}": not valid JSON`);
  }
}

// @unit core.read-pane-config-with Read a persisted pane config, tolerating unknown kinds
// Removing a pane must not make its workspace unloadable. An
// unregistered kind keeps its raw config; a known kind with an invalid
// stored value falls back to its default. Writes go through the strict
// `parsePaneConfigWith`.
export function readPaneConfigWith(registry: PaneRegistry, type: string, raw: unknown): unknown {
  const definition = registry[type];
  if (!definition) return decodeConfig(raw) ?? {};
  return parseWithSchema(definition.configSchema, decodeConfig(raw)) ?? definition.defaultConfig;
}
