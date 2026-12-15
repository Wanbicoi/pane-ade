import { builtinPaneIds } from "@pane-ade/composition";
import type { PanePackageEntry } from "@pane-ade/protocol";
import type { PanePackageRuntime } from "./panes.ts";

// @unit server.report-panes Say which panes the running server loaded and what went wrong
// Built-ins are always present; a user pane is listed whether or not it
// loaded, so an agent editing one sees why it is missing.
export function reportPanes(runtime: PanePackageRuntime | undefined): PanePackageEntry[] {
  const problems = runtime?.problems.all() ?? new Map<string, readonly string[]>();
  const loaded = runtime?.host.panes().map((pane) => pane.descriptor) ?? [];
  const builtins = builtinPaneIds();

  const builtin = builtins.map(
    (id): PanePackageEntry => ({
      id,
      source: "builtin",
      slot: null,
      loaded: true,
      replacedBy: loaded.find((descriptor) => descriptor.slot === id)?.id ?? null,
      errors: [...(problems.get(id) ?? [])],
    }),
  );
  const user = loaded.map(
    ({ id, slot }): PanePackageEntry => ({
      id,
      source: "user",
      slot,
      loaded: true,
      replacedBy: null,
      errors: [...(problems.get(id) ?? [])],
    }),
  );
  const loadedIds = new Set([...builtins, ...loaded.map(({ id }) => id)]);
  const failed = [...problems]
    .filter(([id]) => !loadedIds.has(id))
    .map(
      ([id, errors]): PanePackageEntry => ({
        id,
        source: "user",
        slot: null,
        loaded: false,
        replacedBy: null,
        errors: [...errors],
      }),
    );
  return [...builtin, ...user, ...failed];
}
