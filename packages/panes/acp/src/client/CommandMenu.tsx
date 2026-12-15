import { Icon, List, ListItem, ListItemButton } from "@pane-ade/ui";
import { type ReactElement, useEffect, useRef } from "react";
import type { AcpCommand, AcpCommandKind } from "../shared/index.ts";

const KINDS: Readonly<Record<AcpCommandKind, { icon: string; label: string }>> = {
  command: { icon: "square-slash", label: "command" },
  skill: { icon: "sparkles", label: "skill" },
  mcp: { icon: "plug", label: "MCP prompt" },
};

interface Props {
  commands: readonly AcpCommand[];
  /** The index the arrow keys are on. */
  active: number;
  onPick(command: AcpCommand): void;
}

// @unit acp.command-menu List the commands a `/` could mean, with the one the keys are on
// The composer owns the keys (arrows, Enter, Tab, Escape); a click picks too. The menu
// keeps the active row in view, because a long list of skills scrolls.
export function CommandMenu({ commands, active, onPick }: Props): ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the active row as it moves
  useEffect(() => {
    menu.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  return (
    <div data-pane-ade-slot="acp-menu" ref={menu}>
      <List aria-label="Commands">
        {commands.map((command, index) => (
          <ListItem key={command.name} active={index === active}>
            <ListItemButton
              aria-label={`/${command.name}`}
              aria-current={index === active}
              onClick={() => onPick(command)}
            >
              <Icon
                name={KINDS[command.kind].icon}
                aria-label={KINDS[command.kind].label}
                title={KINDS[command.kind].label}
              />
              <span>/{command.name}</span>
              <span data-pane-ade-slot="acp-menu-hint">
                {[command.hint, command.description].filter(Boolean).join(" · ")}
              </span>
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    </div>
  );
}
