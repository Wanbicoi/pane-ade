import type { OscReport } from "@pane-ade/contracts/terminal";
import type { AgentRecordView } from "./record.ts";

/** What the agents pane offers other panes: records and the signals that feed them. */
export interface AgentsService {
  list(): Promise<AgentRecordView[]>;
  onChange(listener: (agents: AgentRecordView[]) => void): () => void;
  handleReport(paneId: string, report: OscReport): Promise<void>;
  handlePrompt(paneId: string): Promise<void>;
  handleReset(paneId: string): Promise<void>;
  handleExit(paneId: string): Promise<void>;
}
