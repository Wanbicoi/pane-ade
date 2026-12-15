import { onServiceResync, type PanePublisher } from "@pane-ade/sdk/server";
import type { TerminalService } from "../shared/contract/index.ts";

// @unit terminal.wire-pushes Forward terminal output and exit as pushes
// Tracks which panes have produced output. When the terminal process
// restarts, every PTY it held is gone, so each tracked pane gets a
// `terminal.exit` and the client shows it as ended instead of silently dead.
export function wireTerminalMessages(
  terminals: Pick<TerminalService, "onStart" | "onOutput" | "onExit">,
): PanePublisher {
  return {
    wire(emit) {
      const live = new Set<string>();
      const offStart = terminals.onStart(({ paneId }) => emit("terminal.started", { paneId }));
      const offOutput = terminals.onOutput(({ paneId, data, seq }) => {
        live.add(paneId);
        emit("terminal.output", { paneId, data, seq });
      });
      const offExit = terminals.onExit(({ paneId, exitCode }) => {
        live.delete(paneId);
        emit("terminal.exit", { paneId, exitCode: exitCode ?? null });
      });
      const offResync = onServiceResync(terminals, () => {
        for (const paneId of live) emit("terminal.exit", { paneId, exitCode: null });
        live.clear();
      });
      return () => {
        offStart();
        offOutput();
        offExit();
        offResync();
      };
    },
  };
}
