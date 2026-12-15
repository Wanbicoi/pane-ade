import type { BarEntry } from "@pane-ade/core";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  runCommand,
  useClient,
} from "@pane-ade/ui";
import { Fragment, type ReactElement } from "react";
import { commandTitle, useCommandsRevision } from "./commandTitle.ts";

interface CommandMenuProps {
  entry: Extract<BarEntry, { menu: unknown }>;
}

// @unit client.bar-command-menu Render a dropdown of commands
export function CommandMenu({ entry }: CommandMenuProps): ReactElement {
  const runtime = useClient();
  useCommandsRevision();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-pane-ade-slot="button"
        data-variant="ghost"
        data-size={entry.label === undefined ? "icon" : "xs"}
        title={entry.label ?? "menu"}
        aria-label={entry.label === undefined ? "menu" : undefined}
      >
        {entry.icon !== undefined && <Icon name={entry.icon} />} {entry.label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {entry.menu.map((item) => {
          return (
            <Fragment key={`${item.command}:${item.label}`}>
              {item.separatorBefore && <DropdownMenuSeparator />}
              {/* @call client.bar-command-title Disable items whose command cannot run */}
              <DropdownMenuItem
                disabled={commandTitle(runtime, item.command) === null}
                onClick={() => runCommand(item.command, item.args)}
              >
                {item.icon !== undefined && <Icon name={item.icon} />} {item.label}
              </DropdownMenuItem>
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
