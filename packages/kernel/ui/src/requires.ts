import type { ClientManifest } from "@pane-ade/sdk/client";

interface DroppedPane {
  id: string;
  missing: readonly string[];
}

// @unit ui.satisfy-requires Keep the client panes whose required panes are present
// A pane names another by id in `requires` and does not work without it, so
// it is left out rather than shown half-working. A user pane that takes a
// built-in's slot provides that slot's id, so a replacement satisfies it. Leaving
// one pane out can unsatisfy another, so the check repeats until nothing changes.
export function satisfyRequires(
  manifests: readonly ClientManifest[],
  providedSlots: ReadonlySet<string> = new Set(),
): { active: ClientManifest[]; dropped: DroppedPane[] } {
  let active = [...manifests];
  const dropped: DroppedPane[] = [];
  for (;;) {
    const provided = new Set([...providedSlots, ...active.map((manifest) => manifest.id)]);
    const failing = active.filter((manifest) =>
      (manifest.requires ?? []).some((id) => !provided.has(id)),
    );
    if (failing.length === 0) return { active, dropped };
    for (const manifest of failing) {
      dropped.push({
        id: manifest.id,
        missing: (manifest.requires ?? []).filter((id) => !provided.has(id)),
      });
    }
    active = active.filter((manifest) => !failing.includes(manifest));
  }
}
