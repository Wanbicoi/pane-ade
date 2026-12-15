import type { Migration } from "@pane-ade/db";
import { layoutMigrations } from "@pane-ade/layout/migrations";
import { workspaceMigrations } from "@pane-ade/workspace/migrations";
import { SERVER_MANIFESTS } from "../registry.generated.ts";
import { Migration0006 } from "./0006_feature_kv.ts";

// @unit composition.compose-migrations Compose migration sets, refusing duplicate keys
// A key names one migration in one database. Two sources claiming it
// would silently replace one with the other, so that is an error.
/** @public Checked against the composed set in tests. */
export function composeMigrations(
  ...sets: readonly Record<string, Migration>[]
): Record<string, Migration> {
  const composed: Record<string, Migration> = {};
  for (const set of sets) {
    for (const [key, migration] of Object.entries(set)) {
      if (key in composed) throw new Error(`migration key "${key}" is registered twice`);
      composed[key] = migration;
    }
  }
  return composed;
}

// @unit composition.migrations Collect kernel and pane migrations
// Kernel-owned tables first, then every server manifest's declared
// steps, then the pane store. The migrator orders entries by key.
export const MIGRATIONS: Record<string, Migration> = composeMigrations(
  workspaceMigrations,
  layoutMigrations,
  ...SERVER_MANIFESTS.map((manifest) => manifest.migrations ?? {}),
  { "0006_feature_kv": Migration0006 },
);
