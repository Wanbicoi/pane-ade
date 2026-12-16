import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import { SubagentStateIcon } from "./SubagentStateIcon.tsx";
import { type SubagentViewState, subagentSettingLines } from "./subagent-state.ts";
import { Transcript } from "./Transcript.tsx";

interface Props {
  /** The viewer's pane: its transcript keeps its own reading position under this id. */
  paneId: string;
  state: SubagentViewState;
  /** Ask the subagent to stop its work; only offered when the subagent allows it. */
  onCancel(): void;
}

const ignore = (): void => {};

// @unit acp.subagent-view Render one subagent read-only: its state, its description and its transcript
// There is no composer and no answer to a question: the viewer only watches. A stop button shows
// only when the subagent advertised that it can be cancelled.
export function SubagentView({ paneId, state, onCancel }: Props): ReactElement {
  if (state.kind === "gone") {
    return (
      <div data-pane-ade-slot="acp-subagent-pane">
        <p data-pane-ade-slot="acp-note" data-kind="gone">
          This subagent is no longer running.
        </p>
      </div>
    );
  }
  const { subagent, title, stateLabel, entries, cancellable } = state;
  // @call acp.subagent-settings-lines Show the child's settings, read-only
  const settings = subagentSettingLines(subagent.configOptions);
  return (
    <div data-pane-ade-slot="acp-subagent-pane">
      <div data-pane-ade-slot="acp-subagent-head">
        {/* @call acp.subagent-state-icon Show the subagent's state icon at the start of its head */}
        <SubagentStateIcon state={subagent.state} label={stateLabel} />
        <span data-pane-ade-slot="acp-subagent-title">{title}</span>
        {cancellable ? (
          <Button variant="outline" size="xs" onClick={onCancel}>
            <Icon name="square" /> Stop
          </Button>
        ) : null}
      </div>
      {subagent.description ? (
        <div data-pane-ade-slot="acp-subagent-description">
          <AgentMarkdown>{subagent.description}</AgentMarkdown>
        </div>
      ) : null}
      {subagent.cwd ? <p data-pane-ade-slot="acp-subagent-cwd">{subagent.cwd}</p> : null}
      {settings.length === 0 ? null : (
        <ul data-pane-ade-slot="acp-subagent-settings">
          {settings.map((setting) => (
            <li key={setting.id}>
              {setting.label}: {setting.value}
            </li>
          ))}
        </ul>
      )}
      {entries.length === 0 ? (
        <p data-pane-ade-slot="acp-note" data-kind="empty">
          The subagent has no messages yet.
        </p>
      ) : (
        <Transcript
          paneId={paneId}
          entries={entries}
          working={subagent.state === "running"}
          onAnswer={ignore}
          onReplyQuestion={ignore}
          onOpenSubagent={ignore}
        />
      )}
    </div>
  );
}
