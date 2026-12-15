import { type KeymapConfig, useClientState } from "@pane-ade/ui";
import { focusedPaneType } from "@pane-ade/ui/host";
import { commandTitles, displaySequence, type KeymapEntry, keymapEntries } from "./keymap-rows.tsx";

export interface PendingHints {
  /** The chords typed so far, the leader shown as `<leader>`. */
  readonly prefix: string;
  readonly entries: readonly KeymapEntry[];
}

// @unit client.use-keymap-hints Read the keys that continue a pending leader sequence
// A binding scoped to another pane type cannot fire from the focused pane, so it is left out,
// as the keymap leaves it out. Undefined while no sequence is pending or none continues it.
export function useKeymapHints(config: KeymapConfig | undefined): PendingHints | undefined {
  const pending = useClientState((s) => s.pendingSequence);
  // @call ui.focused-pane-type Find the type of the focused pane, to filter scoped bindings
  const focusedType = useClientState((s) => focusedPaneType(s));
  if (!config || pending === "") return undefined;
  // @call client.keymap-entries Pick the bindings that continue the pending prefix
  const entries = keymapEntries(config, commandTitles(), pending).filter(
    (entry) => entry.scope === undefined || entry.scope === focusedType,
  );
  if (entries.length === 0) return undefined;
  // @call client.display-sequence Show the typed chords with the leader as <leader>
  return { prefix: displaySequence(pending, config.leader), entries };
}
