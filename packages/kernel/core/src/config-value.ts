import type { z } from "zod";
import { PaneAdeError } from "./errors.ts";

function formatSectionPath(key: string, path: readonly PropertyKey[]): string {
  let out = key;
  for (const segment of path) {
    out += typeof segment === "number" ? `[${segment}]` : `.${String(segment)}`;
  }
  return out;
}

// @unit core.describe-section-issue Name a config problem with the full path to the failing value
// A custom issue whose params carry `absolute: true` already holds its
// full message and is not prefixed. Shared by the section contract and the
// parsers that reject instead of falling back.
export function describeSectionIssue(key: string, issue: z.core.$ZodIssue): string {
  if (issue.code === "custom" && issue.params?.absolute === true) return issue.message;
  const where = formatSectionPath(key, issue.path);
  if (issue.code === "unrecognized_keys") {
    return `${where} has unknown key "${issue.keys[0]}"`;
  }
  return `${where} ${issue.message}`;
}

// @unit core.describe-zod-issue Name a schema problem without a section prefix
// Used where the caller already names the value, such as a pane
// type in a write error.
export function describeZodIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys") return `unknown key "${issue.keys[0]}"`;
  const where = issue.path.length > 0 ? `${issue.path.join(".")} ` : "";
  return `${where}${issue.message}`;
}

// @unit core.parse-config-or-throw Parse a config value or throw an PaneAdeError naming the first problem
// The throwing twin of `zodConfigSection`, for callers that reject
// invalid config instead of falling back. Both use the same messages.
export function parseConfigOrThrow<S extends z.ZodType>(
  schema: S,
  key: string,
  raw: unknown,
): z.output<S> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  if (!issue) throw new PaneAdeError(`config "${key}" is invalid`);
  throw new PaneAdeError(describeSectionIssue(key, issue));
}
