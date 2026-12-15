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
  terminalResizeParams,
  terminalRestartParams,
  terminalStartParams,
} from "../shared/messages.ts";

/*
 * NOTE: Services the terminal fragment reads directly. `terminals` is the concrete
 * manager so `list` keeps its session shape; `app` is the narrow slice the
 * fragment calls, declared here so the SDK carries no application surface.
 */
interface TerminalRouterDeps {
  terminals: Pick<TerminalService, "list" | "write" | "resize" | "kill">;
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
    list: t.procedure.output(z.array(terminalSessionInfoSchema)).query(() => terminals.list()),
    // @call server.app-start-pane Start the pane runtime under the lock
    start: t.procedure.input(terminalStartParams).mutation(async ({ input }) => {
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
      .input(terminalRestartParams)
      .output(z.boolean())
      .mutation(async ({ input }) => {
        return (
          (await app.restartPane(input.paneId, { workspaceId: input.workspaceId })) !== undefined
        );
      }),
    // @call terminal.write Write terminal input
    input: t.procedure
      .input(terminalInputParams)
      .output(z.void())
      .mutation(async ({ input }) => {
        await terminals.write(input.paneId, input.data);
      }),
    // @call terminal.resize Resize the PTY
    resize: t.procedure
      .input(terminalResizeParams)
      .output(z.void())
      .mutation(async ({ input }) => {
        await terminals.resize(input.paneId, input.cols, input.rows);
      }),
    // @call terminal.kill Kill a PTY session
    kill: t.procedure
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
