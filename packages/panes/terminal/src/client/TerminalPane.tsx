import { Button, Icon, type Pane } from "@pane-ade/ui";
import { type ReactElement, useRef } from "react";
import { restartTerminal } from "./restart.ts";
import { useTerminalState } from "./state.ts";
import { useTerminalSession } from "./useTerminalSession.ts";

// @unit terminal.terminal-pane Render the xterm terminal (headless, CSS vars for colors)
// The session lives in `useTerminalSession`; this half renders the
// host xterm mounts into and the exited overlay.
export function TerminalPane({ pane }: { pane: Pane }): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const termState = useTerminalState((s) => s.states[pane.id]);
  useTerminalSession(pane, hostRef);

  return (
    <div data-pane-ade-slot="terminal-pane">
      <div ref={hostRef} data-pane-ade-slot="terminal-host" />
      {termState === "exited" && (
        <div data-pane-ade-slot="terminal-exited">
          {/* @call terminal.restart-client Restart the shell from the exited overlay */}
          <div data-pane-ade-slot="terminal-exited-inner">
            <p>process exited</p>
            <Button size="xs" variant="outline" onClick={() => restartTerminal(pane.id)}>
              <Icon name="rotate-ccw" /> restart
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
