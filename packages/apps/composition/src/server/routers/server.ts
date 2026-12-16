import { COLOR_SCHEME_MODES } from "@pane-ade/core";
import { type ServerInfo, serverInfoSchema } from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { AppRouterDeps } from "../deps.ts";

type ServerRouterDeps = Pick<
  AppRouterDeps,
  "config" | "safeMode" | "upgradedFrom" | "setColorScheme"
>;

export function readServerInfo(
  { config, safeMode, upgradedFrom }: Pick<AppRouterDeps, "config" | "safeMode" | "upgradedFrom">,
  startedAt: string,
): ServerInfo {
  return {
    configPath: config.configPath,
    configDir: config.configDir,
    databasePath: config.database,
    host: config.host,
    port: config.port,
    pid: process.pid,
    startedAt,
    safeMode,
    upgradedFrom,
  };
}

// @unit composition.trpc-server-info Say which config, database and process the server runs on
// The server reports what it resolved, so a caller never guesses from the
// environment or the working directory. Paths only: the config contents stay
// out, because `ctl` accepts any local caller.
export function createServerRouter(deps: ServerRouterDeps, startedAt: string) {
  const { setColorScheme } = deps;
  return t.router({
    ui: t.router({
      // See server.save-color-scheme.
      setColorScheme: t.procedure
        .meta({
          description:
            "Choose light, dark or system for every client. The server stores the mode and pushes it to all open tabs as the config's `ui.colorScheme`.",
        })
        .input(z.object({ mode: z.enum(COLOR_SCHEME_MODES) }))
        .output(z.void())
        .mutation(({ input }) => setColorScheme(input.mode)),
    }),
    server: t.router({
      info: t.procedure
        .meta({
          description:
            "Say which config file, config folder, database, host, port and process the server runs on, when it started and whether it is in safe mode. Paths only, never config contents.",
        })
        .output(serverInfoSchema)
        .query(() => readServerInfo(deps, startedAt)),
    }),
  });
}
