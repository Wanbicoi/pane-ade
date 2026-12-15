import type { KeymapConfig } from "@pane-ade/ui";
import { commandTitles, type KeymapEntry, keymapEntries } from "./keymap-rows.tsx";

// @unit client.use-keymap-entries List every keymap binding, each with its command's title
export function useKeymapEntries(config: KeymapConfig | undefined): readonly KeymapEntry[] {
  if (!config) return [];
  // NOTE: Command metadata is composed at boot, so the titles come from the runtime.
  const titles = commandTitles();
  // @call client.keymap-entries Pick every binding, with its title, for the full list
  return keymapEntries(config, titles, "");
}
