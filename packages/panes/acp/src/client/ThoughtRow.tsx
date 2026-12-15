import { type ReactElement, useState } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import { DisclosureRow } from "./DisclosureRow.tsx";

type ThoughtEntry = Extract<AcpEntry, { kind: "message" }>;

interface Props {
  entry: ThoughtEntry;
  /** The agent is still thinking, so the row shows its spinner. */
  live: boolean;
}

// @unit acp.thought-row The agent's thinking as a collapsible row like a tool call, opening to the thought as markdown
// The row is the same as a tool call's: the thinking icon, the word Thinking, and a spinner while
// the agent still thinks. It opens to the thought, rendered as markdown.
export function ThoughtRow({ entry, live }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <ul data-pane-ade-slot="acp-activity-list" aria-label="Actions">
      <DisclosureRow
        entryId={entry.id}
        icon="brain"
        title="Thinking"
        label="Thinking"
        running={live}
        failed={false}
        open={open}
        onToggle={() => setOpen((value) => !value)}
      >
        <AgentMarkdown>{entry.text}</AgentMarkdown>
      </DisclosureRow>
    </ul>
  );
}
