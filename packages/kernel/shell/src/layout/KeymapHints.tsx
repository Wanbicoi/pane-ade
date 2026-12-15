import type { ReactElement } from "react";
import { KeymapRows } from "./keymap-rows.tsx";
import type { PendingHints } from "./useKeymapHints.ts";

interface KeymapHintsProps {
  hints: PendingHints;
}

// @unit client.keymap-hints Show the keys that continue a pending leader sequence
// The shell mounts this while a sequence is pending, so it stays up for the leader timeout.
export function KeymapHints({ hints }: KeymapHintsProps): ReactElement {
  return (
    <div data-pane-ade-slot="keymap-hints">
      <code data-pane-ade-slot="keymap-keys">{hints.prefix}</code>
      <KeymapRows entries={hints.entries} />
    </div>
  );
}
