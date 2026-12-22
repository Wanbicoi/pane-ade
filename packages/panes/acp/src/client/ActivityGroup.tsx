import { GuideLine, Icon } from "@pane-ade/ui";
import { type ReactElement, useState } from "react";
import { ActivityRow } from "./ActivityRow.tsx";
import { type ActivityCall, callIcon, summarizeActivity } from "./activity.ts";
import { ToolImage } from "./ToolImage.tsx";

interface Props {
  /** The run of tool calls and subagent messages, oldest first. */
  calls: readonly [ActivityCall, ...ActivityCall[]];
  /** The agent is still working and this is the latest thing it did. */
  live: boolean;
  /** Start with the list open (the scenarios use it; a reader opens it with a click). */
  initiallyOpen?: boolean;
  /** Open the viewer of a subagent in the block. */
  onOpenSubagent(sessionId: string): void;
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

// @unit acp.activity-group A run of tool calls and subagent messages as one line that opens to a list
// Closed, the block is one line, a count with what failed and how many files were edited,
// and while the agent works a preview of the latest thing it did sits below it. Opened, it
// lists each call as a line, and a click opens or closes any of them. A line never opens or
// closes by itself: while the agent works, a call that opened as it ran and shut as it ended
// moved everything below it, and the transcript jumped under the reader. For the same reason
// the preview stays while the block is the live end of the turn, its call finished or not: a
// preview that went with its call shortened the block under a reader at the end.
export function ActivityGroup({
  calls,
  live,
  initiallyOpen = false,
  onOpenSubagent,
}: Props): ReactElement {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const [rowOpen, setRowOpen] = useState<Record<string, boolean>>({});
  // @call acp.summarize-activity Reduce the calls to one line
  const summary = summarizeActivity(calls);
  const latest = summary.latest;
  const working = live && summary.running;
  const images =
    latest.kind === "tool" ? latest.content.filter((item) => item.type === "image") : [];
  const showPreview = live || images.length > 0;
  return (
    <div data-pane-ade-slot="acp-activity" data-live={working} data-failed={summary.failed > 0}>
      <button
        type="button"
        data-pane-ade-slot="acp-activity-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded((now) => !now)}
      >
        {working ? (
          <>
            <Icon name="loader-circle" />
            <span>{plural(summary.count, "action", "actions")}</span>
          </>
        ) : (
          <>
            <Icon name={summary.failed > 0 ? "circle-alert" : "check"} />
            <span>{plural(summary.count, "action", "actions")}</span>
            {summary.failed > 0 && (
              <span data-pane-ade-slot="acp-activity-stat">{`${summary.failed} failed`}</span>
            )}
            {summary.files > 0 && (
              <span data-pane-ade-slot="acp-activity-stat">
                {`${plural(summary.files, "file", "files")} edited`}
              </span>
            )}
          </>
        )}
        <Icon name={expanded ? "chevron-down" : "chevron-right"} />
      </button>
      {showPreview && !expanded && (
        <>
          <div data-pane-ade-slot="acp-activity-preview">
            <Icon name={callIcon(latest)} />
            <span>{latest.title}</span>
          </div>
          {images.map((item, index) => (
            // @call acp.tool-image Show an image returned by the latest tool call, below its title
            <ToolImage
              // biome-ignore lint/suspicious/noArrayIndexKey: image blocks have no id or local state
              key={index}
              image={item.image}
              label={latest.title}
              path={latest.kind === "tool" ? latest.paths[0] : undefined}
            />
          ))}
        </>
      )}
      {expanded && (
        <ul data-pane-ade-slot="acp-activity-list" aria-label="Actions">
          {/* @call ui.guide-line The list's indent line closes the block */}
          <GuideLine open name="list" onToggle={() => setExpanded(false)} />
          {calls.map((call) => (
            // @call acp.activity-row Render one call and what it produced
            <ActivityRow
              key={call.kind === "tool" ? call.id : call.entry.id}
              call={call}
              open={rowOpen[call.kind === "tool" ? call.id : call.entry.id] ?? false}
              onToggle={() =>
                setRowOpen((now) => {
                  const id = call.kind === "tool" ? call.id : call.entry.id;
                  return { ...now, [id]: !now[id] };
                })
              }
              onOpenSubagent={onOpenSubagent}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
