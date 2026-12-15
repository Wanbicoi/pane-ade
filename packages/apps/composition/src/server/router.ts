import { t } from "@pane-ade/sdk/server";
import type { AppRouterDeps } from "./deps.ts";
import { createServerPaneRegistry, type ServerPaneRegistry } from "./manifests.ts";
import { createCatalogRouter, describeProcedures, type ProcedureEntry } from "./routers/catalog.ts";
import { createDoctorRouter } from "./routers/doctor.ts";
import { createEvalRouter } from "./routers/eval.ts";
import { createKernelRouter } from "./routers/kernel.ts";
import { createServerRouter } from "./routers/server.ts";
import { createUserPaneRouter } from "./routers/user-pane.ts";

// @unit composition.trpc-router tRPC router for the control plane
// Thin merge only: the kernel fragment stays here, and every pane
// contributes its own router through its server manifest. Each pane
// router is namespaced under its manifest id, so `terminal.*`,
// `search.*` and `explorer.*` keep their paths. The `catalog.*`
// fragment lists what the running server offers, procedures included, and
// `server.info` says which config and database it runs on.
function buildAppRouter(deps: AppRouterDeps, server: ServerPaneRegistry) {
  // @call composition.trpc-kernel-router Contribute the kernel procedures
  const kernel = createKernelRouter(deps);
  const manifests = server.manifests();
  const panes = t.router(
    Object.fromEntries(
      manifests.flatMap((manifest) =>
        manifest.router
          ? [[manifest.id, manifest.router(deps, deps.registry.scope(manifest.id, manifest))]]
          : [],
      ),
    ),
  );

  // NOTE: The procedure list reads the merged router, which this fragment is part of.
  let listProcedures = (): readonly ProcedureEntry[] => [];
  // @call composition.trpc-catalog Contribute the catalog procedures
  const catalog = createCatalogRouter({
    catalog: deps.composition.catalog,
    panePackages: deps.paneReport,
    procedures: () => listProcedures(),
  });
  // @call composition.trpc-server-info Contribute the server.info procedure
  const startedAt = new Date().toISOString();
  const info = createServerRouter(deps, startedAt);
  // @call composition.trpc-doctor-report Contribute the doctor.report procedure
  const doctor = createDoctorRouter(deps, startedAt);
  // @call composition.trpc-user-pane-invoke Contribute the userPane.invoke procedure
  const userPane = createUserPaneRouter(deps);
  // @call composition.trpc-eval Contribute the eval procedures (off unless dev.eval)
  const evalRouter = createEvalRouter(deps);
  const merged = t.mergeRouters(kernel, panes, catalog, info, doctor, userPane, evalRouter);
  listProcedures = () => describeProcedures(merged);
  return merged;
}

type AppRouter = ReturnType<typeof buildAppRouter>;

export function createAppRouter(
  deps: AppRouterDeps,
  server: ServerPaneRegistry = createServerPaneRegistry(),
): AppRouter {
  return buildAppRouter(deps, server);
}
