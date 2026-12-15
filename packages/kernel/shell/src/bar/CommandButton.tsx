import { Icon, runCommand, useClient } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { commandTitle, useCommandsRevision } from "./commandTitle.ts";

interface CommandButtonProps {
  command: string;
  args?: Record<string, unknown>;
  label?: string;
  icon?: string;
}

// @unit client.bar-command-button Render a button that runs a command
export function CommandButton({ command, args, label, icon }: CommandButtonProps): ReactElement {
  const runtime = useClient();
  useCommandsRevision();
  // @call client.bar-command-title Disable the button when the command cannot run
  const title = commandTitle(runtime, command);
  return (
    <button
      type="button"
      data-pane-ade-slot="button"
      data-variant="ghost"
      data-size={label === undefined ? "icon" : undefined}
      title={title ?? `unknown command ${command}`}
      aria-label={label === undefined ? (title ?? `unknown command ${command}`) : undefined}
      disabled={title === null}
      onClick={() => runCommand(command, args)}
    >
      {icon !== undefined && <Icon name={icon} />} {label}
    </button>
  );
}
