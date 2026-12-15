import type { KeymapConfig } from "@pane-ade/core";
import { displaySequence } from "../layout/keymap-rows.tsx";

// @unit client.shortcut-for Find the key that runs a command in a scope
// The key is the first binding of the command, in config order, that runs it with no
// arguments (a caller that runs the command bare would not match the binding). A
// scoped binding counts only in its own scope; without one, only unscoped bindings count.
export function shortcutFor(
  keymap: KeymapConfig | null | undefined,
  commandId: string,
  scope?: string,
): string | undefined {
  if (!keymap) return undefined;
  for (const [sequence, binding] of Object.entries(keymap.bindings)) {
    if (binding.command !== commandId || binding.args !== undefined) continue;
    if (binding.scope !== undefined && binding.scope !== scope) continue;
    return displaySequence(sequence, keymap.leader);
  }
  return undefined;
}
