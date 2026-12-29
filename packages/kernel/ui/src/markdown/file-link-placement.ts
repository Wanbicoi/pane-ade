import { type FileLinkPlacement, markdownConfigSchema, parseWithSchema } from "@pane-ade/core";
import { clientState } from "../active.ts";

// @unit ui.markdown-file-link-placement Read where a link to a file in markdown opens
// The `markdown.fileLinks.placement` section, read at the click: `split` beside the view, or
// `follow` on the chain of the view. A section the client cannot read falls back to `split`.
export function markdownFileLinkPlacement(): FileLinkPlacement {
  const section = clientState().config?.sections.markdown;
  return parseWithSchema(markdownConfigSchema, section)?.fileLinks.placement ?? "split";
}
