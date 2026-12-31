import { Button, Icon, paneTitle, selectedRangeIn, useSelectionSource } from "@pane-ade/ui";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AcpEntry, AcpQuestionReply } from "../shared/index.ts";
import { ActivityGroup } from "./ActivityGroup.tsx";
import { groupTranscript } from "./activity.ts";
import { followBlockGrowth } from "./follow-growth.ts";
import { MessageEntry } from "./MessageEntry.tsx";
import { PermissionEntry } from "./PermissionEntry.tsx";
import { PlanEntry } from "./PlanEntry.tsx";
import { allPanes } from "./panes.ts";
import { QuestionEntry } from "./QuestionEntry.tsx";
import { useReaderFollow } from "./reader-follow.ts";
import { recallScroll, rememberScroll } from "./scroll-memory.ts";
import { watchSends } from "./send-follow.ts";
import { useAcpState } from "./state.ts";
import { findSubagent, subagentTitle } from "./subagent-state.ts";
import { ThoughtRow } from "./ThoughtRow.tsx";
import { transcriptSelection } from "./transcript-selection.ts";
import { UiEntry } from "./UiEntry.tsx";

interface Props {
  /** The pane the conversation belongs to, so its reading position outlives the tab. */
  paneId: string;
  entries: readonly AcpEntry[];
  /** The agent is mid-turn, so the last block of tool calls is still live. */
  working: boolean;
  onAnswer(entryId: string, optionId: string | null): void;
  onReplyQuestion(entryId: string, reply: AcpQuestionReply): void;
  /** Open the viewer of a subagent this conversation exchanged a message with. */
  onOpenSubagent(sessionId: string): void;
  /** Send a click on a card as the user's next message; absent where nobody can answer. */
  onCardAction?: (message: string) => void;
}

// @unit acp.transcript-view Render the conversation, following its end as it grows
// Runs of tool calls are gathered into activity blocks; everything the user reads or has
// to answer stays outside them. The view follows the end only while the reader is already
// there, so scrolling up to read an earlier reply is not undone by the next chunk. A rail
// of dots on the right edge, one per message the user wrote, jumps back to any of them.
export function Transcript({
  paneId,
  entries,
  working,
  onAnswer,
  onReplyQuestion,
  onOpenSubagent,
  onCardAction,
}: Props): ReactElement {
  const subagents = useAcpState((state) => state.subagents[paneId]);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  // @call ui.selection-source Cite a selection by this chat and the messages it covers
  useSelectionSource(paneId, () => {
    const box = log.current;
    // @call ui.selected-range Read the text selected in the conversation
    const selected = box ? selectedRangeIn(box) : undefined;
    if (!box || !selected) return undefined;
    const pane = allPanes().find((candidate) => candidate.id === paneId);
    const title = pane ? paneTitle(pane) : "agent chat";
    // @call acp.transcript-selection Read the messages the selection covers
    return transcriptSelection(box, selected, { paneId, title });
  });
  // @call acp.recall-scroll Read where the reader left this conversation
  const [left] = useState(() => recallScroll(paneId));
  // @call acp.reader-follow Decide from the reader's own input whether the view follows the end
  const reader = useReaderFollow({ following: left?.following ?? true, top: left?.top ?? 0 });
  const [atEnd, setAtEnd] = useState(left?.following ?? true);
  // Back on this tab: put the reader where they were, before the first paint.
  useLayoutEffect(() => {
    if (left && !left.following && log.current) log.current.scrollTop = left.top;
  }, [left]);
  const count = entries.length;
  const last = entries.at(-1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll again when the entries change
  useEffect(() => {
    if (reader.following()) end.current?.scrollIntoView?.({ block: "end" });
  }, [count, last]);
  // @call acp.follow-growth Keep the view at the end as the reply's blocks grow
  // biome-ignore lint/correctness/useExhaustiveDependencies: watch the blocks again when the entries change
  useEffect(() => {
    const box = log.current;
    if (!box) return undefined;
    return followBlockGrowth(box, () => {
      if (reader.following()) end.current?.scrollIntoView?.({ block: "end" });
    });
  }, [count, last]);
  // @call acp.group-activity Gather each run of tool calls into one block
  // A subagent in a block is named by the chat's record of it, as its viewer is.
  const items = groupTranscript(entries, {
    title: (sessionId) => subagentTitle(findSubagent(subagents, sessionId) ?? { sessionId }),
    state: (sessionId) => findSubagent(subagents, sessionId)?.state,
  });
  const prompts = entries.flatMap((entry) =>
    entry.kind === "message" && entry.role === "user" ? [entry] : [],
  );
  // @unit acp.jump-to-prompt Scroll the conversation to one of the user's earlier messages
  // The reader stops following the end: the jump is where they chose to read.
  const jump = (id: string): void => {
    reader.leave();
    log.current
      ?.querySelector(`[data-entry-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  };
  const { rejoin } = reader;
  // @unit acp.scroll-to-bottom Scroll the conversation back to its end
  // Shown only while the reader is above the end; the view follows new output again after.
  // Stable across renders, so the send registration below is not re-run each render.
  const toBottom = useCallback((): void => {
    rejoin();
    end.current?.scrollIntoView?.({ block: "end", behavior: "smooth" });
  }, [rejoin]);
  // @call acp.watch-sends Register how this conversation goes to its end when a message is sent
  useEffect(() => watchSends(paneId, toBottom), [paneId, toBottom]);
  return (
    <div data-pane-ade-slot="acp-transcript-frame">
      <div
        ref={log}
        data-pane-ade-slot="acp-transcript"
        role="log"
        aria-label="Conversation"
        {...reader.input}
        onScroll={(event) => {
          const box = event.currentTarget;
          setAtEnd(reader.scrolled(box));
          // @call acp.remember-scroll Keep the reading position for the next time the tab shows
          rememberScroll(paneId, { top: box.scrollTop, following: reader.following() });
        }}
      >
        {items.map((item, index) => {
          if (item.kind === "activity") {
            return (
              // @call acp.activity-group Show a run of tool calls and their output
              <ActivityGroup
                key={item.id}
                calls={item.calls}
                live={working && index === items.length - 1}
                onOpenSubagent={onOpenSubagent}
              />
            );
          }
          const entry = item.entry;
          switch (entry.kind) {
            case "message":
              if (entry.role === "thought") {
                // @call acp.thought-row Show the thought as a row like a tool call
                return (
                  <ThoughtRow
                    key={entry.id}
                    entry={entry}
                    live={working && index === items.length - 1}
                  />
                );
              }
              // @call acp.message-entry Render the message and its text
              return <MessageEntry key={entry.id} entry={entry} />;
            case "plan":
              return <PlanEntry key={entry.id} entry={entry} />;
            case "permission":
              return (
                <PermissionEntry
                  key={entry.id}
                  entry={entry}
                  onAnswer={(optionId) => onAnswer(entry.id, optionId)}
                />
              );
            case "question":
              // @call acp.question-entry Show the agent's question and fields
              return (
                <QuestionEntry
                  key={entry.id}
                  entry={entry}
                  onReply={(reply) => onReplyQuestion(entry.id, reply)}
                />
              );
            case "ui":
              // @call acp.ui-card Draw the agent's card
              return <UiEntry key={entry.id} entry={entry} onAction={onCardAction} />;
            default: {
              const unreachable: never = entry;
              return unreachable;
            }
          }
        })}
        <div ref={end} data-pane-ade-slot="acp-transcript-end" />
      </div>
      {!atEnd && (
        <div data-pane-ade-slot="acp-scroll-bottom">
          <Button size="icon" variant="ghost" aria-label="Scroll to bottom" onClick={toBottom}>
            <Icon name="arrow-down" />
          </Button>
        </div>
      )}
      {prompts.length > 0 && (
        <nav data-pane-ade-slot="acp-history" aria-label="Your messages">
          {prompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              data-pane-ade-slot="acp-history-item"
              aria-label={`Jump to: ${prompt.text}`}
              onClick={() => jump(prompt.id)}
            >
              <span>{prompt.text}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
