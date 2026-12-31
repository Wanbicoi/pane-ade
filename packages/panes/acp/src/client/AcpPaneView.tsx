import { Button, Icon } from "@pane-ade/ui";
import { type ReactElement, useRef } from "react";
import type { AcpImage, AcpQuestionReply, AcpSubagent } from "../shared/index.ts";
import { Composer } from "./Composer.tsx";
import { ConfigOptionPicker, pickableOptions } from "./ConfigOptionPicker.tsx";
import { ModePicker } from "./ModePicker.tsx";
import type { Mention } from "./mention.ts";
import { QueuedMessages } from "./QueuedMessages.tsx";
import { SubagentMenu } from "./SubagentMenu.tsx";
import { followSend } from "./send-follow.ts";
import { Transcript } from "./Transcript.tsx";
import { useTypeIntoComposer } from "./type-to-compose.ts";
import { formatUsage } from "./usage.ts";
import type { AcpViewState } from "./view-state.ts";

interface Props {
  /** The pane's id: its unsent message is kept under it. */
  paneId: string;
  /** The body state: loading, failed to start, or the conversation. */
  state: AcpViewState;
  /** True while this is the shell's focused pane on a desktop: the message box then takes the keyboard. */
  focused: boolean;
  /** `mentions` are the absolute paths of the files the text names; `images` the ones pasted. */
  onSend(text: string, mentions: string[], images: AcpImage[]): void;
  /** Ask the user for a file to attach; null when they give up. */
  onPickFile(): Promise<Mention | null>;
  onCancel(): void;
  onUnqueue(queuedId: string): void;
  /** Stop the turn and send a queued message next. */
  onSendNow(queuedId: string): void;
  onAnswer(entryId: string, optionId: string | null): void;
  /** Answer or decline a question the agent asked. */
  onReplyQuestion(entryId: string, reply: AcpQuestionReply): void;
  /** Switch the agent to one of the modes it offered. */
  onSetMode(modeId: string): void;
  /** Set one of the session options the agent offered (model, effort ...). */
  onSetConfig(configId: string, value: string | boolean): void;
  /** Start a new session in place of the one that failed to start. */
  onRestart(): void;
  /** The subagents the agent announced for this chat, listed in the config row. */
  subagents: readonly AcpSubagent[];
  /** Open the viewer of one subagent. */
  onOpenSubagent(sessionId: string): void;
}

// @unit acp.pane-view Render the agent chat: conversation, composer and option pickers
// A stopped session keeps its transcript; a note says why it stopped. The session's
// title and its buttons are in the pane header.
export function AcpPaneView({
  paneId,
  state,
  focused,
  onSend,
  onPickFile,
  onCancel,
  onUnqueue,
  onSendNow,
  onAnswer,
  onReplyQuestion,
  onSetMode,
  onSetConfig,
  onRestart,
  subagents,
  onOpenSubagent,
}: Props): ReactElement {
  const composer = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useTypeIntoComposer({ body: root, composer, active: state.kind === "ready", focused });
  if (state.kind === "loading") {
    return (
      <div data-pane-ade-slot="acp-pane">
        <p data-pane-ade-slot="acp-note" data-kind="loading">
          Starting the agent…
        </p>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div data-pane-ade-slot="acp-pane">
        <p data-pane-ade-slot="acp-error" role="alert">
          {state.message}
        </p>
        <Button variant="outline" size="xs" onClick={onRestart}>
          <Icon name="rotate-ccw" /> try again
        </Button>
      </div>
    );
  }
  const { status, entries, commands, modes, configOptions, usage } = state;
  const shownOptions = pickableOptions(configOptions);
  // NOTE: The protocol says config options supersede modes: when the agent offers the mode there,
  // the generic control shows it and the older mode picker stays out of the way.
  const modeFromOptions = shownOptions.some((option) => option.category === "mode");
  // @call acp.format-usage Write the context usage
  const shownUsage = formatUsage(usage);
  const stopped = status.state === "error" || status.state === "closed";
  // NOTE: A question nobody answered: a message sent now declines it, so the box can send.
  const asking = entries.some((entry) => entry.kind === "question" && entry.outcome === undefined);
  // The config row sits in the composer, under the box: the usage, the subagents, then the pickers, scrolling sideways on a narrow pane.
  const config = (
    <div data-pane-ade-slot="acp-config">
      {shownUsage === undefined ? null : <span title={shownUsage.title}>{shownUsage.label}</span>}
      {/* @call acp.subagent-menu List the chat's subagents after the usage */}
      <SubagentMenu subagents={subagents} onOpen={onOpenSubagent} />
      <div data-pane-ade-slot="acp-config-pickers">
        <ConfigOptionPicker options={shownOptions} disabled={stopped} onPick={onSetConfig} />
        {modeFromOptions ? null : (
          <ModePicker modes={modes} disabled={stopped} onPick={onSetMode} />
        )}
      </div>
    </div>
  );
  return (
    <div data-pane-ade-slot="acp-pane" ref={root}>
      {entries.length === 0 ? (
        <p data-pane-ade-slot="acp-note" data-kind="empty">
          Ask the agent something.
        </p>
      ) : (
        <>
          {/* @call acp.transcript-view Render each message and question in the conversation */}
          <Transcript
            key={paneId}
            paneId={paneId}
            entries={entries}
            working={status.state === "busy"}
            onAnswer={onAnswer}
            onReplyQuestion={onReplyQuestion}
            onOpenSubagent={onOpenSubagent}
            onCardAction={(message) => {
              // @call acp.follow-send Bring the chat to its end as the card's message goes
              followSend(paneId);
              onSend(message, [], []);
            }}
          />
        </>
      )}
      <QueuedMessages queued={status.queued ?? []} onUnqueue={onUnqueue} onSendNow={onSendNow} />
      <Composer
        paneId={paneId}
        busy={status.state === "busy" && !asking}
        disabled={stopped || status.state === "starting"}
        canImage={status.canImage === true}
        commands={commands}
        inputRef={composer}
        onPickFile={onPickFile}
        onSend={(text, mentions, images) => {
          // @call acp.follow-send Bring the chat to its end as the typed message goes
          followSend(paneId);
          onSend(text, mentions, images);
        }}
        onCancel={onCancel}
        footer={config}
      />
      {stopped && status.error !== undefined && status.error !== "" ? (
        <p data-pane-ade-slot="acp-error" role="alert">
          {`${status.agent ?? "agent"} stopped: ${status.error}`}
        </p>
      ) : null}
    </div>
  );
}
