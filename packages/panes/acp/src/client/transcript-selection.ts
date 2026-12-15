import type { PaneSelection } from "@pane-ade/sdk";
import type { SelectedRange } from "@pane-ade/ui";

interface TranscriptContext {
  /** The chat pane the transcript belongs to. */
  paneId: string;
  /** What the chat is called, for the cite. */
  title: string;
}

/** The ids of the messages and tool calls a selection touches, in the order they appear. */
function entryIdsIn(log: Element, span: Range): string[] {
  const ids: string[] = [];
  for (const element of log.querySelectorAll("[data-entry-id]")) {
    const id = element.getAttribute("data-entry-id");
    if (id !== null && span.intersectsNode(element) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

// @unit acp.transcript-selection Cite selected chat text by the chat and the messages it covers
// Another agent reading the quote gets the chat's pane id and the message ids,
// so it can read those messages whole, tool calls included, with `acp.snapshot`.
export function transcriptSelection(
  log: Element,
  { text, range }: SelectedRange,
  { paneId, title }: TranscriptContext,
): PaneSelection {
  const entryIds = entryIdsIn(log, range);
  const first = entryIds[0];
  const last = entryIds.at(-1);
  const where =
    first === undefined
      ? ""
      : first === last
        ? `, entry ${first}`
        : `, entries ${first} to ${last}`;
  return {
    text,
    cite: `agent chat "${title}" (pane ${paneId})${where}`,
    data: { chatPaneId: paneId, entryIds },
  };
}
