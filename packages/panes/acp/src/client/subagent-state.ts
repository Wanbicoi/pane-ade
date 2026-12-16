import type { AcpConfigOption, AcpEntry, AcpSubagent } from "../shared/index.ts";

/** The `data-state` the kernel's state-icon slot styles (the agents pane's OSC states). */
type AgentIconState = "working" | "blocked";

// @unit acp.subagent-state-label Name a subagent's state for the reader
// The state is whatever the agent reports (`running`, `idle`, `requires_action`, `unknown`); a
// state this client does not know is shown as the agent wrote it, and no state is "not reported".
export function subagentStateLabel(state: string | undefined): string {
  switch (state) {
    case undefined:
      return "State not reported";
    case "running":
      return "Running";
    case "idle":
      return "Idle";
    case "requires_action":
      return "Needs action";
    case "unknown":
      return "Unknown";
    default:
      return state;
  }
}

// @unit acp.subagent-title Name a subagent by the title its chat gave it
// A subagent without a title is named by the start of its session id, so two of them stay apart.
export function subagentTitle(subagent: Pick<AcpSubagent, "sessionId" | "title">): string {
  const title = subagent.title?.trim();
  return title ? title : `Subagent ${subagent.sessionId.slice(0, 8)}`;
}

// Which agent-state icon a subagent's state shows: running spins, one that needs the user is blocked,
// and an idle or unknown one has none. The icon itself is `SubagentStateIcon`.
export function subagentStateIcon(
  state: string | undefined,
): { icon: string; state: AgentIconState } | null {
  switch (state) {
    case "running":
      return { icon: "loader-circle", state: "working" };
    case "requires_action":
      return { icon: "triangle-alert", state: "blocked" };
    default:
      return null;
  }
}

// @unit acp.subagent-settings-lines Write a child's settings as `name: value` lines for the viewer
// A select shows the name of its current value, a boolean On or Off. Read-only: nothing here sends a change.
export function subagentSettingLines(
  options: readonly AcpConfigOption[],
): Array<{ id: string; label: string; value: string }> {
  return options.map((option) => {
    if (option.type === "boolean") {
      return { id: option.id, label: option.name, value: option.current ? "On" : "Off" };
    }
    const chosen = option.values.find((value) => value.value === option.current);
    return { id: option.id, label: option.name, value: chosen?.name ?? option.current };
  });
}

// @unit acp.subagent-find Find the subagent a viewer names among the ones its chat announced
export function findSubagent(
  subagents: readonly AcpSubagent[] | undefined,
  sessionId: string,
): AcpSubagent | undefined {
  return subagents?.find((one) => one.sessionId === sessionId);
}

interface SubagentMenuItem {
  sessionId: string;
  title: string;
  stateLabel: string;
  state: string | undefined;
}

// @unit acp.subagent-menu-items List the subagents a chat's dropdown offers, in the order the agent announced them
export function subagentMenuItems(subagents: readonly AcpSubagent[]): SubagentMenuItem[] {
  return subagents.map((subagent) => ({
    sessionId: subagent.sessionId,
    title: subagentTitle(subagent),
    stateLabel: subagentStateLabel(subagent.state),
    state: subagent.state,
  }));
}

export type SubagentViewState =
  | { kind: "gone" }
  | {
      kind: "ready";
      subagent: AcpSubagent;
      title: string;
      stateLabel: string;
      entries: readonly AcpEntry[];
      /** True when the subagent can be stopped now: it advertised a cancel and is running. */
      cancellable: boolean;
    };

// @unit acp.subagent-view-state Pick the viewer's body: the subagent and its transcript, or that it is gone
// A subagent is gone when its chat no longer announces it: the chat ended, or the agent never
// announced that id. A gone subagent has no transcript to show and no cancel to offer. A finished
// (idle) subagent has no work left to stop, so its cancel is not offered even when advertised.
export function subagentViewState(
  subagent: AcpSubagent | undefined,
  entries: readonly AcpEntry[],
): SubagentViewState {
  if (subagent === undefined) return { kind: "gone" };
  return {
    kind: "ready",
    subagent,
    title: subagentTitle(subagent),
    stateLabel: subagentStateLabel(subagent.state),
    entries,
    cancellable: subagent.cancellable && subagent.state === "running",
  };
}

// @unit acp.subagent-pane-find Find the viewer already open for one subagent of a chat
// A viewer is a `subagent` pane whose config names its chat and the subagent's session. The
// kernel reuses only singleton pane types, so the chat looks its viewer up here before it opens one.
export function findSubagentPane<P extends { type: string; config: unknown }>(
  panes: readonly P[],
  parentPaneId: string,
  sessionId: string,
): P | undefined {
  return panes.find((pane) => {
    if (pane.type !== "subagent") return false;
    const config: unknown = pane.config;
    if (typeof config !== "object" || config === null) return false;
    return (
      "parentPane" in config &&
      config.parentPane === parentPaneId &&
      "sessionId" in config &&
      config.sessionId === sessionId
    );
  });
}
