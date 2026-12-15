import { PaneAdeError } from "./errors.ts";

// @unit core.parse-positive-int Parse a positive integer from a flag or environment value
// Digits only, so "1.5", "1e3", "-1" and "" are rejected instead of
// turning into a surprising count. The name is what the user typed, so the
// message says which flag or variable to fix.
export function parsePositiveInt(name: string, value: string | number): number {
  const text = typeof value === "string" ? value.trim() : String(value);
  const parsed = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new PaneAdeError(`invalid ${name} "${value}": expected a positive integer`);
  }
  return parsed;
}
