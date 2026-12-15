import { Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { DisplayState } from "./state.ts";

// Partial spins like working: a subagent is still running under a finished pane.
const CONFIG: Record<DisplayState, { icon: string; label: string }> = {
  working: { icon: "loader-circle", label: "working" },
  partial: { icon: "loader-circle", label: "partial" },
  blocked: { icon: "triangle-alert", label: "blocked" },
  done: { icon: "circle-check", label: "done" },
  error: { icon: "circle-x", label: "error" },
  idle: { icon: "circle", label: "idle" },
};

// @unit agent.state-icon Render the icon for an agent state
export function StateIcon({ state }: { state: DisplayState; className?: string }): ReactElement {
  const { icon } = CONFIG[state];
  return <Icon name={icon} data-pane-ade-slot="state-icon" data-state={state} aria-label={state} />;
}
