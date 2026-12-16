import { PaneAdeError } from "@pane-ade/core";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { AppRouterDeps } from "../deps.ts";

type UserPaneRouterDeps = Pick<AppRouterDeps, "layout" | "callUserPane">;

const callParams = z.object({
  paneId: z.string().meta({
    description: "An open pane; the call goes to the user pane that owns its type.",
  }),
  method: z.string().meta({ description: "The user pane's server method to run." }),
  params: z.unknown().optional().meta({
    description: "The method's input, schema-checked like the browser's calls.",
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
    }),
  });
}
