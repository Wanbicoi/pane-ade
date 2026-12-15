import {
  type KernelService,
  type Pane,
  PaneAdeError,
  parseWithSchema,
  resolveWirePath,
} from "@pane-ade/sdk";
import type {
  PaneRuntime,
  PaneRuntimeStartOptions,
  PaneRuntimeStartResult,
} from "@pane-ade/sdk/server";
import { z } from "zod";
import type { TerminalService } from "../shared/contract/index.ts";
import type { TerminalReplay, TerminalSessionInfo } from "../shared/contract/session.ts";
import { terminalPaneConfigSchema } from "../shared/pane.ts";

const startSizeSchema = z.object({ cols: z.number().optional(), rows: z.number().optional() });

// @unit terminal.pane-runtime Run terminal panes: attach to or start a session, and restart it
export function terminalPaneRuntime(
  terminals: TerminalService,
  kernel: Pick<KernelService, "getWorkspace">,
): PaneRuntime<TerminalSessionInfo, TerminalReplay> {
  /*
   * NOTE: A terminal always starts in a directory: the pane's configured `cwd`
   * (resolved against the workspace root) or the workspace root itself. There
   * is no server-cwd fallback, so a pane whose workspace is gone is an error. The kernel
   * hands a runtime the workspace it runs in as `pane.surfaceId`: the pane's own surface when
   * it sits on a workspace, else the workspace the caller works in.
   */
  const placeFor = async (
    pane: Pane,
    configured?: string,
  ): Promise<{ cwd: string; host: string }> => {
    const workspace = await kernel.getWorkspace(pane.surfaceId);
    if (!workspace) {
      throw new PaneAdeError(`terminal pane ${pane.id} has no workspace to start in`);
    }
    return {
      cwd: configured ? resolveWirePath(workspace.path, configured) : workspace.path,
      host: workspace.host,
    };
  };

  return {
    type: "terminal",

    async start(
      pane: Pane,
      opts: PaneRuntimeStartOptions,
    ): Promise<PaneRuntimeStartResult<TerminalSessionInfo, TerminalReplay> | undefined> {
      // NOTE: An exited session is attached too, so a finished command keeps showing its
      // output; `restart` is what runs it again.
      // @call terminal.info Look for an existing session
      const existing = await terminals.info(pane.id);
      if (existing) {
        // NOTE: The terminal contract says `null` for absent replay; the SDK says `undefined`.
        return {
          info: existing,
          replay: (await terminals.replay(pane.id)) ?? undefined,
          started: false,
        };
      }
      const config = parseWithSchema(terminalPaneConfigSchema, pane.config) ?? {};
      // @call terminal.start Start a session in the pane's directory
      const info = await terminals.start(pane.id, {
        ...(await placeFor(pane, config.cwd)),
        argv: config.argv,
        ...startSizeSchema.parse(opts),
      });
      return { info, replay: undefined, started: true };
    },

    async restart(pane: Pane): Promise<TerminalSessionInfo | undefined> {
      const config = parseWithSchema(terminalPaneConfigSchema, pane.config) ?? {};
      // @call terminal.restart-shared Restart the session
      return terminals.restart(pane.id, {
        ...(await placeFor(pane, config.cwd)),
        argv: config.argv,
      });
    },
  };
}
