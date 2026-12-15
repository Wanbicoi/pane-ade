import { trpcQuery } from "@pane-ade/ui";
import { z } from "zod";
import {
  type TerminalReplay,
  type TerminalSessionInfo,
  terminalSessionInfoSchema,
} from "../shared/contract/index.ts";
import type {
  TerminalInputParams,
  TerminalKillParams,
  TerminalResizeParams,
  TerminalRestartParams,
  TerminalStartParams,
} from "../shared/messages.ts";

/*
 * NOTE: Terminal slice of the typed RPC map. Declared in the owning pane so the
 * kernel never names pane vocabulary; deleting the pane drops the slice
 * with it.
 */
declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "terminal.list": { input: undefined; output: unknown };
  }
  interface TrpcMutations {
    "terminal.start": {
      input: TerminalStartParams;
      output: {
        started: boolean;
        replay: TerminalReplay | null;
        /** False when the pane attached to a session whose process already exited. */
        running: boolean;
      };
    };
    "terminal.restart": { input: TerminalRestartParams; output: unknown };
    "terminal.input": { input: TerminalInputParams; output: unknown };
    "terminal.resize": { input: TerminalResizeParams; output: unknown };
    "terminal.kill": { input: TerminalKillParams; output: unknown };
  }
}

const responseSchema = z.array(terminalSessionInfoSchema);

// @unit terminal.list-sessions List live terminal sessions
export async function fetchTerminals(): Promise<TerminalSessionInfo[]> {
  // @call terminal.list Ask the server for every live session
  const result = await trpcQuery("terminal.list");
  const parsed = responseSchema.safeParse(result);
  if (!parsed.success) throw new Error("invalid terminals response");
  return parsed.data;
}
