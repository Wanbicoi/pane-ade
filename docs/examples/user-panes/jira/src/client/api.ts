import { paneClient } from "@pane-ade/ui";
import type { methods } from "../shared/methods.ts";

export const PANE = "jira";

// Calls are typed by the schemas the pane declares in `shared/methods.ts` (a type-only import).
export const api = paneClient<typeof methods>(PANE);

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** The wire sends `null` for an empty field; the client uses `undefined` for every absence. */
export function absent<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}
