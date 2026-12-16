import type {
  PaneContext,
  PaneRestartResult,
  PaneStartOptions,
  PaneStartResult,
} from "@pane-ade/sdk";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { TerminalService } from "../shared/contract/index.ts";
import { terminalSessionInfoSchema } from "../shared/contract/session.ts";
import {
  terminalInputParams,
  terminalKillParams,
  terminalReadParams,
  terminalReadResult,
  terminalResizeParams,
  terminalRestartParams,
  terminalStartParams,
} from "../shared/messages.ts";
import { plainText } from "./plain-text.ts";

/*
 * NOTE: Services the terminal fragment reads directly. `terminals` is the concrete
 * manager so `list` keeps its session shape; `app` is the narrow slice the
 * fragment calls, declared here so the SDK carries no application surface.
 */
interface TerminalRouterDeps {
  terminals: Pick<TerminalService, "list" | "write" | "resize" | "kill" | "replay" | "isRunning">;
  app: {
    startPane(
      paneId: string,
      opts: PaneStartOptions,
      context?: PaneContext,
    ): Promise<PaneStartResult | undefined>;
    restartPane(paneId: string, context?: PaneContext): Promise<PaneRestartResult | undefined>;
  };
}

// @unit terminal.trpc-router tRPC fragment for the terminal procedures
// Built with the shared SDK `t`. Input/resize/kill call the
// `TerminalManager` directly and start/restart go through the application
// layer. WS stays the push channel; `start` still returns its replay in-band.
function buildTerminalRouter(deps: TerminalRouterDeps) {
  const { terminals, app } = deps;
  return t.router({
    // @call terminal.list List terminals
    list: t.procedure
      .meta({ description: "Lists every terminal session with its pane id and whether it runs." })
      .output(z.array(terminalSessionInfoSchema))
      .query(() => terminals.list()),
    // @call terminal.plain-text Read the scrollback as plain text
    read: t.procedure
      .meta({
        description:
          "Reads a terminal's output as plain text, escape codes removed. Call it again to see new output; nothing streams through ctl. Empty until the shell has written something.",
      })
      .input(terminalReadParams)
      .output(terminalReadResult)
      .query(async ({ input }) => {
        const replay = await terminals.replay(input.paneId);
        return {
          running: await terminals.isRunning(input.paneId),
          text: replay === null ? "" : plainText(replay.data, input.lines),
        };
      }),
    // @call server.app-start-pane Start the pane runtime under the lock
    start: t.procedure
      .meta({
        description:
          "Starts the shell of a terminal pane, or attaches to the running one, and returns its scrollback as raw terminal output. A pane from pane.create has no shell until this runs or a browser tab shows it. Read output with terminal.read.",
      })
      .input(terminalStartParams)
      .mutation(async ({ input }) => {
        const result = await app.startPane(
          input.paneId,
          { cols: input.cols, rows: input.rows },
          { workspaceId: input.workspaceId },
        );
        // A pane closed before its start arrived has no runtime: a plain "not started" result,
        // not an error response, so the client's request never fails.
        if (!result) return { started: false, replay: null, running: false };
        // NOTE: Delivered in-band: HTTP has no per-peer notify channel.
        const info = terminalSessionInfoSchema.safeParse(result.info);
        return {
          started: result.started,
          // NOTE: The kernel result omits an absent replay; the browser API says null.
          replay: result.replay ?? null,
          // NOTE: Unreadable info is not evidence of a live process; never claim one.
          running: info.success ? info.data.running : false,
        };
      }),
    // @call server.app-restart-pane Restart a pane runtime
    restart: t.procedure
      .meta({ description: "Kills the shell and starts a new one in the same pane." })
      .input(terminalRestartParams)
      .output(z.boolean())
      .mutation(async ({ input }) => {
        return (
          (await app.restartPane(input.paneId, { workspaceId: input.workspaceId })) !== undefined
        );
      }),
    // @call terminal.write Write terminal input
    input: t.procedure
      .meta({
        description:
          "Types into a terminal pane's shell. It runs with the user's permissions; send only what the user asked for, and never into your own pane.",
      })
      .input(terminalInputParams)
      .output(z.void())
      .mutation(async ({ input }) => {
        await terminals.write(input.paneId, input.data);
      }),
    // @call terminal.resize Resize the PTY
    resize: t.procedure
      .meta({
        description:
          "Sets the shell's columns and rows. The browser does this itself for a pane it shows.",
      })
      .input(terminalResizeParams)
      .output(z.void())
      .mutation(async ({ input }) => {
        await terminals.resize(input.paneId, input.cols, input.rows);
      }),
    // @call terminal.kill Kill a PTY session
    kill: t.procedure
      .meta({
        description: "Kills the shell process; the pane stays open. Never kill your own pane.",
      })
      .input(terminalKillParams)
      .output(z.void())
      .mutation(async ({ input }) => {
        await terminals.kill(input.paneId);
      }),
  });
}

type TerminalRouter = ReturnType<typeof buildTerminalRouter>;

// @unit terminal.create-router Create the terminal tRPC router
export function createTerminalRouter(deps: TerminalRouterDeps): TerminalRouter {
  // @call terminal.trpc-router Build the terminal procedures
  return buildTerminalRouter(deps);
}
