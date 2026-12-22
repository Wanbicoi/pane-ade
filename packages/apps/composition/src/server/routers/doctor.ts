import { VERSION } from "@pane-ade/core";
import { doctorReportSchema } from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import type { AppRouterDeps } from "../deps.ts";
import { readServerInfo } from "./server.ts";

type DoctorRouterDeps = Pick<
  AppRouterDeps,
  "config" | "safeMode" | "upgradedFrom" | "paneReport" | "doctorFacts"
>;

// @unit composition.trpc-doctor-report Gather what a user needs to troubleshoot this install
// One read of the version, the build, the changelog, the server's resolved
// settings, every config file, the theme files, the database and every pane. Paths and
// states only: config contents stay out, because `ctl` accepts any local caller.
export function createDoctorRouter(deps: DoctorRouterDeps, startedAt: string) {
  return t.router({
    doctor: t.router({
      report: t.procedure
        .meta({
          description:
            "Answer what is wrong with this install in one read: version, build and unreleased changes, the server's host, port and config folder, whether the last config edit took effect (`config.error`), every config file it loads (`configFiles`: the main config, the local override, the active workspace's files and each user pane's own `pane-ade.json` and `pane-ade.local.json`, with whether each exists, parses and is in effect), each theme and whether its file exists, the database path and size, every pane (built-in and user) with its load errors, and where the log file is. Reports paths and states, never config contents. Call it before reading diagnostics.log.",
        })
        .output(doctorReportSchema)
        .query(async () => ({
          version: VERSION,
          server: readServerInfo(deps, startedAt),
          panes: [...deps.paneReport()],
          ...(await deps.doctorFacts()),
        })),
    }),
  });
}
