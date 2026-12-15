#!/usr/bin/env bun
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { setSelfCommand } from "@pane-ade/loader/self-command";
import { loadPanes, run } from "./index.ts";

// @unit server.dev-config Resolve the dev config path
// Accepts -c/--config, falls back to PANE_ADE_CONFIG, then to the
// standard resolution (~/.config/pane-ade/config.json).
function devConfigPath(): string | undefined {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      options: { config: { type: "string", short: "c" } },
    });
    if (typeof values.config === "string") return values.config;
  } catch {
    console.error("usage: bun packages/apps/server/src/dev.ts [--config <path>]");
    process.exit(1);
  }
  return process.env.PANE_ADE_CONFIG;
}

// Children start as they do in production, through the CLI entry; this server is not that entry.
setSelfCommand([process.execPath, join(import.meta.dir, "../../cli/bin/pane-ade.ts")]);

const configPath = devConfigPath();
const panes = await loadPanes({ path: configPath });
const config = loadPaneAdeConfig(
  {
    path: configPath,
  },
  panes.composition,
);
const server = await run(config, { panes });
console.log(`\n  pane-ade dev server → ${server.url}\n`);
