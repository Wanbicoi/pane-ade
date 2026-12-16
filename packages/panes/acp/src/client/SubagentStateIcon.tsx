import { Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { subagentStateIcon } from "./subagent-state.ts";

interface Props {
  /** The state the agent reported for the subagent. */
  state: string | undefined;
  /** The state's name for the reader: the icon's title and label. */
  label: string;
}

// @unit acp.subagent-state-icon Show a subagent's state as the agent-state icon, at the start of its line
// A running subagent spins as the agent's working icon does, one that needs the user shows the blocked
// icon, and an idle or unknown one shows nothing.
export function SubagentStateIcon({ state, label }: Props): ReactElement | null {
  const icon = subagentStateIcon(state);
  if (icon === null) return null;
  return (
    <Icon
      name={icon.icon}
      data-pane-ade-slot="state-icon"
      data-state={icon.state}
      title={label}
      aria-label={label}
    />
  );
}
