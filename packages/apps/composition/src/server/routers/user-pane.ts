import { PaneAdeError } from "@pane-ade/core";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { AppRouterDeps } from "../deps.ts";

type UserPaneRouterDeps = Pick<AppRouterDeps, "layout" | "callUserPane" | "reloadUserPane">;

const callParams = z.object({
  paneId: z.string().meta({
    description: "An open pane; the call goes to the user pane that owns its type.",
  }),
  method: z.string().meta({ description: "The user pane's server method to run." }),
  params: z.unknown().optional().meta({
    description: "The method's input, schema-checked like the browser's calls.",
  }),
});

const reloadParams = z.object({
  id: z.string().meta({
    description: "The user pane's package id, as `pane-ade user-panes` lists it.",
  }),
});

// @unit composition.trpc-user-pane-invoke Call a method on the user pane behind a pane
// A user pane cannot add procedures, so `ctl` reaches its server methods here: the
// pane id names an open pane, and the call goes to the user pane that owns its type,
// with the same schema checks as the browser's HTTP route. Any method runs, so a
// `list` reads and a `create` writes.
export function createUserPaneRouter(deps: UserPaneRouterDeps) {
  return t.router({
    userPane: t.router({
      invoke: t.procedure
        .meta({
          description:
            'Run one server method of a user pane: `{"paneId","method","params"}` returns `{"result": ...}`. Any method runs (a create writes), so call only what you mean to.',
        })
        .input(callParams)
        .output(z.object({ result: z.unknown() }))
        .mutation(async ({ input }) => {
          // @call layout.get-pane Load pane
          const pane = await deps.layout.getPane(input.paneId);
          if (!pane) throw new PaneAdeError(`no pane ${input.paneId}`);
          return { result: await deps.callUserPane(pane.type, input.method, input.params) };
        }),
      // @unit composition.trpc-user-pane-reload Reload a user pane on demand
      // How an edit to a loaded pane takes effect: its config files are re-read, its client is
      // rebuilt, its server restarts and open browsers reload it. A change to `src/shared/` or
      // `package.json` is not applied; that needs a restart of pane-ade.
      reload: t.procedure
        .meta({
          description:
            'Applies an edit to a loaded user pane: re-reads its `pane-ade.json`, rebuilds its client, restarts its server and reloads it in open browsers. Run it after editing `src/client/`, `src/server/` or its config; pane-ade does not watch pane folders. A change to `src/shared/` (other than `methods.ts`) or `package.json` is not applied by it: the result then lists a problem that says to restart pane-ade. Returns `{"problems": [...]}`, empty when the reload worked; the same lines go to the diagnostics log.',
        })
        .input(reloadParams)
        .output(z.object({ problems: z.array(z.string()) }))
        .mutation(async ({ input }) => ({
          problems: [...(await deps.reloadUserPane(input.id))],
        })),
    }),
  });
}
