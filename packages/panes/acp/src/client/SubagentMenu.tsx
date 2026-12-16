import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpSubagent } from "../shared/index.ts";
import { SubagentStateIcon } from "./SubagentStateIcon.tsx";
import { subagentMenuItems } from "./subagent-state.ts";

interface Props {
  subagents: readonly AcpSubagent[];
  /** Open the viewer of the subagent with this session id. */
  onOpen(sessionId: string): void;
}

// @unit acp.subagent-menu List the chat's subagents in a dropdown; picking one opens its viewer
// Nothing shows until the agent has announced a subagent. Each row names the subagent and its state.
export function SubagentMenu({ subagents, onOpen }: Props): ReactElement | null {
  if (subagents.length === 0) return null;
  const items = subagentMenuItems(subagents);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-pane-ade-slot="button"
        data-variant="ghost"
        data-size="xs"
        aria-label={`Subagents: ${items.length}`}
      >
        <Icon name="bot" /> {items.length}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => (
          <DropdownMenuItem
            key={item.sessionId}
            title={item.title}
            onClick={() => onOpen(item.sessionId)}
          >
            {/* @call acp.subagent-state-icon Show the subagent's state icon at the start of its row */}
            <SubagentStateIcon state={item.state} label={item.stateLabel} />
            {item.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
