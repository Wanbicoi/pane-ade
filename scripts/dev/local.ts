#!/usr/bin/env bun
import { mkdtempSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { spawn } from "bun";
import { type DevPorts, portsForSlot, slotsForRoot } from "./ports.ts";

const root = resolve(import.meta.dir, "../..");

interface DevOptions {
  tempDb: boolean;
  config: string | null;
}

function readOptions(): DevOptions {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        "temp-db": { type: "boolean" },
        config: { type: "string" },
      },
    });
    return {
      tempDb: values["temp-db"] === true,
      config: typeof values.config === "string" ? values.config : null,
    };
  } catch {
    console.error("usage: bun scripts/dev/local.ts [--temp-db] [--config <path>]");
    process.exit(1);
  }
}

function isWorktreeCheckout(): boolean {
  try {
    return statSync(join(root, ".git")).isFile();
  } catch {
    return false;
  }
}

// @unit dev.port-free Test whether a TCP port can be bound on loopback
function portFree(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const probe = createServer();
    probe.unref();
    probe.once("error", () => resolvePort(false));
    probe.once("listening", () => probe.close(() => resolvePort(true)));
    probe.listen({ port, host: "127.0.0.1", exclusive: true });
  });
}

// @unit dev.pick-ports Find the first free API/UI port pair for this checkout
async function pickPorts(): Promise<DevPorts> {
  for (const slot of slotsForRoot(root, isWorktreeCheckout())) {
    const ports = portsForSlot(slot);
    if ((await portFree(ports.api)) && (await portFree(ports.ui))) return ports;
  }
  throw new Error(
    "no free dev port pair in 4780-4879 / 5173-5272; stop another dev server or set PANE_ADE_PORT/PANE_ADE_UI_PORT",
  );
}

const options = readOptions();
const ports = await pickPorts();
const database = options.tempDb
  ? join(mkdtempSync(join(tmpdir(), "pane-ade-dev-")), "pane-ade.db")
  : null;

const serverArgs = ["bun", "--hot", "packages/apps/server/src/dev.ts"];
if (options.config) serverArgs.push("--config", options.config);

const uiDir = join(root, "packages/apps/client");
const baseEnv = { ...process.env };
const serverEnv: Record<string, string> = { ...baseEnv, PANE_ADE_PORT: String(ports.api) };
if (database) serverEnv.PANE_ADE_DB = database;

// @unit dev.start-stack Start the server and Vite on this checkout's ports
// Both children share PANE_ADE_PORT so the Vite proxy follows the server,
// and PANE_ADE_UI_PORT pins Vite instead of letting it fall back to another port.
const server = spawn(serverArgs, {
  cwd: root,
  env: serverEnv,
  stdio: ["inherit", "inherit", "inherit"],
});
const ui = spawn(["bun", "run", "dev"], {
  cwd: uiDir,
  env: {
    ...baseEnv,
    PANE_ADE_PORT: String(ports.api),
    PANE_ADE_UI_PORT: String(ports.ui),
    // NOTE: A throwaway database invalidates the ids the browser cached last run.
    ...(database ? { VITE_PANE_ADE_NO_BOOT_CACHE: "1" } : {}),
  },
  stdio: ["inherit", "inherit", "inherit"],
});

console.log(
  [
    "",
    `  pane-ade dev — ${isWorktreeCheckout() ? "worktree" : "main checkout"} ${root}`,
    `  UI   http://127.0.0.1:${ports.ui}`,
    `  API  http://127.0.0.1:${ports.api}`,
    `  DB   ${database ?? "configured database"}`,
    "",
  ].join("\n"),
);

let shuttingDown = false;
function shutdown(code: number): void {
  if (shuttingDown) return;
  shuttingDown = true;
  server.kill();
  ui.kill();
  process.exitCode = code;
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

server.exited.then((code) => {
  if (shuttingDown) return;
  console.error(`[pane-ade] dev server exited with ${code}`);
  shutdown(code ?? 1);
});
ui.exited.then((code) => {
  if (shuttingDown) return;
  console.error(`[pane-ade] dev ui exited with ${code}`);
  shutdown(code ?? 1);
});

await Promise.all([server.exited, ui.exited]);
