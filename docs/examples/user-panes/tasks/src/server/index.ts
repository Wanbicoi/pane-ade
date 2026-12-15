import { TERMINAL, type TerminalService } from "@pane-ade/contracts/terminal";
import { KERNEL, kernelHost, PaneAdeError } from "@pane-ade/sdk";
import { defineServerPane, method, type PaneHostContext } from "@pane-ade/sdk/server";
import { TASKS_DEFAULT_CONFIG, type TasksConfig } from "../shared/config.ts";
import { commandParams, methods, restartParams } from "../shared/methods.ts";
import { listSource, renderRun } from "./list.ts";

type Terminal = Pick<TerminalService, "list" | "onStart" | "onExit">;

function terminalOf(ctx: PaneHostContext): Terminal {
  return ctx.services.get(TERMINAL);
}

// The workspace a call names, with its host and root. The kernel answers for the host.
async function workspaceOf(ctx: PaneHostContext, workspaceId: string) {
  const workspace = (await ctx.workspaces.list()).find((item) => item.id === workspaceId);
  if (!workspace) throw new PaneAdeError(`no workspace ${workspaceId}`);
  return workspace;
}

function hostOf(ctx: PaneHostContext, hostId: string) {
  return kernelHost(ctx.services.get(KERNEL), hostId);
}

// `config` is read on every call, so editing a source applies to the next list or run.
function configOf(ctx: PaneHostContext): TasksConfig {
  return ctx.config<TasksConfig>() ?? TASKS_DEFAULT_CONFIG;
}

// The disposers live in this closure, so each activation owns its own subscriptions.
export default (() => {
  let offTerminal: (() => void)[] = [];
  return defineServerPane({
    methods: {
      // What each source of the workspace can run; a failing source reports `error`.
      list: method(methods.list.params, async ({ workspaceId }, ctx) => {
        const workspace = await workspaceOf(ctx, workspaceId);
        const host = await hostOf(ctx, workspace.host);
        const results = await Promise.all(
          configOf(ctx).sources.map((source) =>
            listSource(host, source, workspace.path).catch((error: unknown) => ({
              source: source.name,
              tasks: [],
              error: error instanceof Error ? error.message : String(error),
            })),
          ),
        );
        return results.filter((result) => result !== undefined);
      }),

      // The shell command that runs one task, and the directory it runs in.
      command: method(commandParams, async ({ workspaceId, source, task }, ctx) => {
        const config = configOf(ctx);
        const found = config.sources.find((candidate) => candidate.name === source);
        if (!found) throw new PaneAdeError(`unknown task source "${source}"`);
        const workspace = await workspaceOf(ctx, workspaceId);
        const host = await hostOf(ctx, workspace.host);
        const cwd = await ctx.workspaces.resolve(workspaceId, found.cwd ?? ".");
        // The canonical path is the last word on a cwd: it must exist and be reachable.
        try {
          await host.fs.stat(cwd);
        } catch {
          throw new PaneAdeError(`task cwd cannot be used: ${cwd}`);
        }
        return {
          argv: [host.shell, "-c", renderRun(found.run, task)],
          cwd,
          placement: config.placement,
        };
      }),

      // The terminal session of every pane; a pane with no session has not run (or the server restarted).
      sessions: async (_params, ctx) =>
        (await terminalOf(ctx).list()).map((session) => ({
          paneId: session.paneId,
          running: session.running,
          exitCode: session.exitCode,
          startedAt: session.startedAt,
        })),

      // Restart a finished run's terminal in place. The kernel owns the restart, so the client cannot.
      restart: method(restartParams, async ({ paneId }, ctx) => {
        const restarted = await ctx.services.get(KERNEL).restartPane(paneId);
        return restarted !== undefined && restarted !== null;
      }),
    },

    activate(ctx) {
      const changed = (): void => ctx.publish("tasks.changed", {});
      const terminal = terminalOf(ctx);
      offTerminal = [terminal.onStart(changed), terminal.onExit(changed)];
    },

    dispose() {
      for (const off of offTerminal) off();
      offTerminal = [];
    },
  });
})();
