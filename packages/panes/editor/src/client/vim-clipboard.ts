import { Vim } from "@replit/codemirror-vim";
import type { EditorPaneConfig } from "../shared/index.ts";

const CONTEXTS = ["normal", "visual"];

type YankTarget = "clipboard" | "registers";

export function yankTargetOf(config: EditorPaneConfig): YankTarget {
  return config.vimClipboard === false ? "registers" : "clipboard";
}

// @unit editor.apply-yank-on-focus Apply the pane's clipboard choice when the editor gets focus
export function applyYankOnFocus(config: EditorPaneConfig): void {
  // @call editor.copy-yank Copy yanks to the clipboard or keep them in vim's registers
  setYankTarget(yankTargetOf(config));
}

/*
 * Vim keeps its mappings in one global table, shared by every editor, so the pane that
 * has focus sets the target. The browser only offers the clipboard on a secure origin,
 * so elsewhere a yank stays in vim's registers.
 */
// @unit editor.copy-yank Copy what a yank takes to the system clipboard, or keep it in vim's registers
export function setYankTarget(target: YankTarget): void {
  for (const context of CONTEXTS) Vim.unmap("y", context);
  if (target === "registers") return;
  if (typeof navigator === "undefined" || navigator.clipboard === undefined) return;
  for (const context of CONTEXTS) Vim.noremap("y", '"+y', context);
}
