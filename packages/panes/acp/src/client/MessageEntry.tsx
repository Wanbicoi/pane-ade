import type { ReactElement } from "react";
import type { AcpEntry } from "../shared/index.ts";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import { imageSource } from "./image.ts";

type MessageEntry = Extract<AcpEntry, { kind: "message" }>;

interface Props {
  entry: MessageEntry;
}

// @unit acp.message-entry Render one message of the conversation
// The agent's replies are markdown. What the user typed and errors stay plain text, so stray
// asterisks do not turn into formatting. Images show as thumbnails before their message's text.
// Thoughts are not messages here: they render as rows like a tool call (see acp.thought-row).
export function MessageEntry({ entry }: Props): ReactElement {
  const images = entry.images?.map((image, index) => (
    <img
      // biome-ignore lint/suspicious/noArrayIndexKey: an image has no id; a sent message never changes
      key={index}
      data-pane-ade-slot="acp-message-image"
      src={imageSource(image)}
      alt={
        entry.role === "agent"
          ? `Image ${index + 1} from the agent`
          : `Attachment ${index + 1} sent with the message`
      }
    />
  ));
  return (
    <div data-pane-ade-slot="acp-message" data-role={entry.role} data-entry-id={entry.id}>
      {images}
      {entry.role === "agent" ? (
        <>
          {/* @call acp.agent-markdown Render the agent's reply with markdown */}
          <AgentMarkdown>{entry.text}</AgentMarkdown>
        </>
      ) : (
        entry.text
      )}
    </div>
  );
}
