import { type ReactElement, useMemo } from "react";
import { type ActivityCall, editChange, isRunning } from "./activity.ts";
import { DisclosureRow } from "./DisclosureRow.tsx";
import { SubagentBody } from "./SubagentBody.tsx";
import { ToolBody } from "./ToolBody.tsx";
import { toolKind } from "./tool-kind.ts";

interface Props {
  call: ActivityCall;
  open: boolean;
  onToggle(): void;
  onOpenSubagent(sessionId: string): void;
}

// @unit acp.activity-row One call in a block: a line that opens to what it produced
// The line is the kind's icon, the title, the lines an edit added and removed (counted here,
// since the agent sends none), and a mark while it runs or after it failed. A subagent's line
// shows its state where an edit shows its counts, and opens to the message with the viewer's button.
export function ActivityRow({ call, open, onToggle, onOpenSubagent }: Props): ReactElement {
  // @call acp.edit-change Count the lines the edit added and removed
  // NOTE: Memoized: the count is a line comparison of both texts, and the row re-renders on every
  // push that changes another entry.
  const change = useMemo(() => (call.kind === "tool" ? editChange(call) : null), [call]);
  if (call.kind === "subagent") {
    return (
      <DisclosureRow
        entryId={call.entry.id}
        icon="bot"
        title={call.title}
        label={`Subagent: ${call.title}`}
        {...(call.stateLabel === undefined ? {} : { stat: call.stateLabel })}
        titleIcon={
          call.entry.direction === "sent"
            ? { name: "send", label: "Sent to the subagent" }
            : { name: "corner-down-right", label: "Reply from the subagent" }
        }
        running={call.running}
        failed={false}
        open={open}
        onToggle={onToggle}
      >
        <SubagentBody entry={call.entry} onOpen={() => onOpenSubagent(call.entry.sessionId)} />
      </DisclosureRow>
    );
  }
  // @call acp.tool-kind Pick the icon for the kind of call
  const kind = toolKind(call.toolKind);
  return (
    <DisclosureRow
      entryId={call.id}
      icon={kind.icon}
      title={call.title}
      label={`${kind.label}: ${call.title}, ${call.status.replace("_", " ")}`}
      status={call.status}
      {...(change === null ? {} : { stat: `+${change.added} −${change.removed}` })}
      running={isRunning(call)}
      failed={call.status === "failed"}
      open={open}
      onToggle={onToggle}
    >
      {/* @call acp.tool-body Show the result of the tool call */}
      <ToolBody tool={call} />
    </DisclosureRow>
  );
}
