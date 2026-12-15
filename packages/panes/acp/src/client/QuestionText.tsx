import type { ReactElement } from "react";
import { AgentMarkdown } from "./AgentMarkdown.tsx";

interface Props {
  children: string;
}

// @unit acp.question-text Show text the agent wrote in a question as markdown
// The question, a field's description and the record of an answer carry the agent's own
// words, which use the same markdown as its replies and get the same look.
export function QuestionText({ children }: Props): ReactElement {
  return (
    <div data-pane-ade-slot="acp-message" data-role="agent">
      {/* @call acp.agent-markdown Render the question text with the agent's markdown behavior */}
      <AgentMarkdown>{children}</AgentMarkdown>
    </div>
  );
}
