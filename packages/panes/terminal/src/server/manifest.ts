import { KERNEL } from "@pane-ade/sdk";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { terminalConfigSchema } from "../shared/config.ts";
import { TERMINAL } from "../shared/contract/index.ts";
import { terminalManifest } from "../shared/manifest.ts";
import { wireTerminalMessages } from "./methods.ts";
import { terminalMigrations } from "./migrations/index.ts";
import { createTerminalRouter } from "./router.ts";
import { terminalPaneRuntime } from "./runtime.ts";

type TerminalKernelDeps = Pick<Parameters<typeof createTerminalRouter>[0], "app">;

// @unit terminal.server Contribute the terminal server surface
export const terminalServerManifest: ServerManifest<TerminalKernelDeps> = {
  ...terminalManifest,
  provides: [TERMINAL],
  // NOTE: A terminal starts in a workspace directory, so the pane runtime reads the
  // workspace path from the kernel.
  requires: [KERNEL],
  process: { child: "terminal" },
  config: terminalConfigSchema,
  migrations: terminalMigrations,
  router: (deps, services) =>
    createTerminalRouter({ ...deps, terminals: services.require(TERMINAL) }),
  // @call terminal.wire-pushes Wire terminal output
  publishers: (_deps, services) => [wireTerminalMessages(services.require(TERMINAL))],
  paneRuntimes: (_deps, services) => [
    terminalPaneRuntime(services.require(TERMINAL), services.require(KERNEL)),
  ],
  // @call terminal.forget Kill the PTY and drop history
  onPaneClose: (_deps, services) => [(paneId) => services.require(TERMINAL).forget(paneId)],
};
