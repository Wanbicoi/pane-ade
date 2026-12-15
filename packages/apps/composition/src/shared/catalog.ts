import { createCommandRegistry, type PaneDefinition } from "@pane-ade/core";
import type { PaneManifest } from "@pane-ade/sdk";
import { KERNEL_VALIDATORS } from "./kernel/commands.ts";
import { KERNEL_MANIFEST } from "./kernel/manifest.ts";
import { SHARED_MANIFESTS } from "./registry.generated.ts";

/*
 * A pane set is what a user changes relative to the built-ins: a manifest
 * can fill the slot of a built-in (replacing it entirely) or be added next to
 * them. The built-ins stay the fallback, so an empty set keeps the app exactly
 * as shipped.
 */
export interface PaneSet {
  readonly replace?: Readonly<Record<string, PaneManifest>>;
  readonly add?: readonly PaneManifest[];
}

/*
 * @summary The side-neutral catalog one boot composes
 * @details Both the browser and the server read it, so pane and command lookups
 * | share one registry instance and duplicate detection runs once. Each boot
 * | creates its own; nothing is process-wide.
 */
export interface Catalog {
  readonly panes: Readonly<Record<string, PaneDefinition>>;
  readonly commands: ReturnType<typeof createCommandRegistry>;
}

const BUILTINS: readonly PaneManifest[] = SHARED_MANIFESTS;

// @unit catalog.compose Compose the side-neutral catalog from the active manifests
// Duplicate detection runs inside the pane and command registries,
// so a user pane that collides with a built-in fails here, not silently.
export function createCatalog(set: PaneSet = {}): Catalog {
  const replaced = new Set(Object.keys(set.replace ?? {}));
  const manifests: PaneManifest[] = [
    KERNEL_MANIFEST,
    ...BUILTINS.filter((manifest) => !replaced.has(manifest.id)),
    ...Object.values(set.replace ?? {}),
    ...(set.add ?? []),
  ];
  const panes: Record<string, PaneDefinition> = {};
  for (const manifest of manifests) {
    for (const definition of Object.values(manifest.panes ?? {})) {
      if (Object.hasOwn(panes, definition.type)) {
        throw new Error(`duplicate pane definition: ${definition.type}`);
      }
      panes[definition.type] = definition;
    }
  }
  return {
    panes,
    commands: createCommandRegistry(
      manifests.flatMap((manifest) => manifest.commands ?? []),
      KERNEL_VALIDATORS,
    ),
  };
}

export const BUILTIN_CATALOG: Catalog = createCatalog();

export function builtinPaneIds(): readonly string[] {
  return BUILTINS.map((manifest) => manifest.id);
}
