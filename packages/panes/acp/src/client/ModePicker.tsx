import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { AcpModes } from "../shared/index.ts";

interface Props {
  modes: AcpModes | null;
  /** True while there is no session to switch. */
  disabled: boolean;
  onPick(modeId: string): void;
}

// @unit acp.mode-picker Show the agent's mode and let the user switch it
// The mode is how much the agent may do without asking (ask before edits, accept edits,
// plan only, and so on), and the agent names them. With fewer than two there is nothing to
// switch, so nothing shows.
export function ModePicker({ modes, disabled, onPick }: Props): ReactElement | null {
  if (modes === null || modes.available.length < 2) return null;
  const current = modes.available.find((mode) => mode.id === modes.current);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-pane-ade-slot="button"
        data-variant="ghost"
        data-size="xs"
        disabled={disabled}
        aria-label={`Permission mode: ${current?.name ?? modes.current}`}
        title={current?.description}
      >
        <Icon name="shield" /> {current?.name ?? modes.current}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {modes.available.map((mode) => (
          <DropdownMenuItem
            key={mode.id}
            aria-current={mode.id === modes.current}
            title={mode.description}
            onClick={() => onPick(mode.id)}
          >
            {mode.id === modes.current ? <Icon name="check" /> : null} {mode.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
