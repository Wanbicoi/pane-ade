import { VERSION } from "@pane-ade/core";
import { doctorReportSchema } from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import type { AppRouterDeps } from "../deps.ts";
import { readServerInfo } from "./server.ts";

type DoctorRouterDeps = Pick<AppRouterDeps, "config" | "safeMode" | "paneReport" | "doctorFacts">;

// @unit composition.trpc-doctor-report Gather what a user needs to troubleshoot this install
// One read of the version, the build, the changelog, the server's resolved
// settings, the config and theme files, the database and every pane. Paths and
// states only: config contents stay out, because `ctl` accepts any local caller.
export function createDoctorRouter(deps: DoctorRouterDeps, startedAt: string) {
  return t.router({
    doctor: t.router({
      report: t.procedure.output(doctorReportSchema).query(async () => ({
        version: VERSION,
        server: readServerInfo(deps, startedAt),
        panes: [...deps.paneReport()],
        ...(await deps.doctorFacts()),
      })),
    }),
  });
}
