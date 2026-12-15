import type { OscReport, TerminalService } from "@pane-ade/contracts/terminal";
import { errorMessage } from "@pane-ade/sdk";

type TerminalSignalSource = Pick<TerminalService, "onReport" | "onPrompt" | "onReset" | "onExit">;

interface AgentSignalSink {
  handleReport(paneId: string, report: OscReport): Promise<void>;
  handlePrompt(paneId: string): Promise<void>;
  handleReset(paneId: string): Promise<void>;
  handleExit(paneId: string): Promise<void>;
}

// @unit agent.follow-terminal-signals Turn PTY signals into agent records
// Tasks run on one serialized tail so agent state is applied in PTY
// order. Errors are logged and never thrown; a rejected task does not poison
// the next one.
export function followTerminalSignals(
  source: TerminalSignalSource,
  sink: AgentSignalSink,
  log: (message: string) => void,
): () => void {
  let tail: Promise<void> = Promise.resolve();
  const run = (label: string, task: () => Promise<void>): void => {
    tail = tail.then(task, task).catch((error: unknown) => {
      log(`${label} failed: ${errorMessage(error)}`);
    });
  };

  const offs = [
    source.onReport(({ paneId, report }) => {
      // @call agent.handle-report Apply an agent's state report
      run("agent report", () => sink.handleReport(paneId, report));
    }),
    source.onPrompt(({ paneId }) => {
      // @call agent.handle-prompt Retire agents whose command ended when a new prompt appears
      run("agent prompt", () => sink.handlePrompt(paneId));
    }),
    source.onReset(({ paneId }) => {
      // @call agent.handle-reset Forget the pane's agents after a terminal reset
      run("agent reset", () => sink.handleReset(paneId));
    }),
    source.onExit(({ paneId }) => {
      // @call agent.handle-exit Retire live agents when the shell exits
      run("agent exit", () => sink.handleExit(paneId));
    }),
  ];

  return () => {
    for (const off of offs) off();
  };
}
