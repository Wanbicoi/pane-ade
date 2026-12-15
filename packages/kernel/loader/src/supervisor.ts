import { PaneSupervisor } from "./supervisor/pane-supervisor.ts";
import type { SupervisedPane, SuperviseOptions } from "./supervisor/types.ts";

export type {
  PaneBridge,
  ServiceGateway,
  SupervisedPane,
} from "./supervisor/types.ts";

// @unit loader.supervise-pane Run a pane's server code in a child process and keep it alive
// The child speaks JSON-RPC over stdio. An unexpected exit restarts it
// with growing backoff; too many crashes inside the window mark it failed and
// leave a trail in the log. A crash never reaches the kernel process.
export function supervisePane(options: SuperviseOptions): SupervisedPane {
  return new PaneSupervisor(options).start();
}
