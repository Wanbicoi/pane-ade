import type { AcpEntry } from "../shared/index.ts";
import { changeCounts, lineDiff } from "./line-diff.ts";
import { toolKind } from "./tool-kind.ts";

export type ToolEntry = Extract<AcpEntry, { kind: "tool" }>;

/** A message exchanged with a subagent, with the subagent's name and state as the chat knows them. */
export interface SubagentCall {
  kind: "subagent";
  entry: Extract<AcpEntry, { kind: "subagent" }>;
  title: string;
  stateLabel: string | undefined;
  /** True while the subagent reports itself running: its row shows the spinner, the block does not. */
  running: boolean;
}

/** One call in an activity block: a tool call, or a subagent the chat exchanged a message with. */
export type ActivityCall = ToolEntry | SubagentCall;

/** How a subagent is named in the transcript, by its session id. */
interface SubagentNames {
  title(sessionId: string): string;
  /** The state the agent reports for the subagent, as written; undefined when none is reported. */
  state(sessionId: string): string | undefined;
  stateLabel(sessionId: string): string | undefined;
}

const NO_NAMES: SubagentNames = {
  title: () => "Subagent",
  state: () => undefined,
  stateLabel: () => undefined,
};

type TranscriptItem =
  | { kind: "entry"; entry: Exclude<AcpEntry, { kind: "tool" | "subagent" }> }
  | { kind: "activity"; id: string; calls: [ActivityCall, ...ActivityCall[]] };

// @unit acp.group-activity Gather each run of tool calls and subagent messages into one activity block
// A message, a plan, a permission prompt or a question ends a run, so what the user reads
// and what waits on the user stay outside the blocks and are never folded away. A subagent
// message counts with the tool calls: it is the agent doing work, one call among them.
export function groupTranscript(
  entries: readonly AcpEntry[],
  names: SubagentNames = NO_NAMES,
): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  for (const entry of entries) {
    if (entry.kind !== "tool" && entry.kind !== "subagent") {
      items.push({ kind: "entry", entry });
      continue;
    }
    const call: ActivityCall =
      entry.kind === "tool"
        ? entry
        : {
            kind: "subagent",
            entry,
            title: names.title(entry.sessionId),
            stateLabel: names.stateLabel(entry.sessionId),
            running: names.state(entry.sessionId) === "running",
          };
    const last = items.at(-1);
    if (last?.kind === "activity") last.calls.push(call);
    else items.push({ kind: "activity", id: entry.id, calls: [call] });
  }
  return items;
}

// A subagent's spinner is its own row's; the block's summary counts tool calls only.
export const isRunning = (call: ActivityCall): boolean =>
  call.kind === "tool" && (call.status === "pending" || call.status === "in_progress");

/** The icon of a call's kind: the tool's kind, or the bot for a subagent. */
export const callIcon = (call: ActivityCall): string =>
  call.kind === "tool" ? toolKind(call.toolKind).icon : "bot";

interface ActivitySummary {
  count: number;
  failed: number;
  running: boolean;
  files: number;
  latest: ActivityCall;
}

// @unit acp.summarize-activity Reduce a block of tool calls and subagent messages to its one-line summary
export function summarizeActivity(
  calls: readonly [ActivityCall, ...ActivityCall[]],
): ActivitySummary {
  const paths = new Set<string>();
  for (const call of calls) {
    if (call.kind !== "tool") continue;
    for (const item of call.content) if (item.type === "diff") paths.add(item.path);
  }
  return {
    count: calls.length,
    failed: calls.filter((call) => call.kind === "tool" && call.status === "failed").length,
    running: calls.some(isRunning),
    files: paths.size,
    latest: calls[calls.length - 1] ?? calls[0],
  };
}

// @unit acp.edit-change The lines an edit tool call added and removed, or null when it edited nothing
// The agent sends no counts, only the texts before and after, so they are counted here
// from the same comparison the diff is drawn from.
export function editChange(tool: ToolEntry): { added: number; removed: number } | null {
  let added = 0;
  let removed = 0;
  let edited = false;
  for (const item of tool.content) {
    if (item.type !== "diff") continue;
    edited = true;
    const counts = changeCounts(lineDiff(item.oldText, item.newText));
    added += counts.added;
    removed += counts.removed;
  }
  return edited ? { added, removed } : null;
}
