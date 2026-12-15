import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { AgentMarkdown } from "./AgentMarkdown.tsx";

type SubagentBodyEntry = Extract<AcpEntry, { kind: "subagent" }>;

interface Props {
  entry: SubagentBodyEntry;
  onOpen(): void;
}

// @unit acp.subagent-body What a subagent's row opens to: the message the chat exchanged with it, and a button to its viewer
// The text is markdown, as agent messages are. Its direction shows as an icon on the row's line.
export function SubagentBody({ entry, onOpen }: Props): ReactElement {
  return (
    <>
      <div data-pane-ade-slot="acp-subagent-message" data-direction={entry.direction}>
        {entry.text ? <AgentMarkdown>{entry.text}</AgentMarkdown> : null}
      </div>
      <Button variant="outline" size="xs" onClick={onOpen}>
        <Icon name="bot" /> Open viewer
      </Button>
    </>
  );
}
