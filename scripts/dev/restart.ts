#!/usr/bin/env bun
// Rebuild, then swap the running `pane-ade` server for a fresh one that survives the caller.
// Safe to run from a pane-ade terminal: the swap runs in its own session, so killing the old
// server (and the pty this script runs in) does not stop it.
//   bun scripts/dev/restart.ts [pane-ade args...]   rebuild, kill the old server, start a new one
//   bun scripts/dev/restart.ts --stop               kill the old server only
import { spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "bun";

const root = resolve(import.meta.dir, "../..");
const pidFile = join(tmpdir(), "pane-ade.pid");
const logFile = join(tmpdir(), "pane-ade.log");
const port = 4780;

const SWAP = "--swap";
const STOP = "--stop";

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error ? String(error.code) : undefined;
}

// The pid recorded by the last restart, if that process group is still alive.
function recordedGroup(): number | undefined {
  let text: string;
  try {
    text = readFileSync(pidFile, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  }
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (errorCode(error) === "ESRCH") return undefined;
    throw error;
  }
  return pid;
}

// The pid listening on the default port, for a server this script did not start.
function listenerPid(): number | undefined {
  const out = spawnSync("ss", ["-ltnpH", `sport = :${port}`], { encoding: "utf8" }).stdout;
  const match = /pid=(\d+)/.exec(out);
  return match ? Number(match[1]) : undefined;
}

function signal(pid: number, name: "SIGTERM" | "SIGKILL"): void {
  try {
    process.kill(pid, name);
  } catch (error) {
    // A process that already exited is the goal.
    if (errorCode(error) !== "ESRCH") throw error;
  }
}

// @unit dev.stop-old Signal the old server's process group (or its pid) and wait for the port to free
async function stopOld(): Promise<void> {
  const group = recordedGroup();
  const target = group === undefined ? listenerPid() : -group;
  if (target !== undefined) signal(target, "SIGTERM");
  // Sequential on purpose: poll until the port frees, for at most ten seconds.
  for (let i = 0; i < 50 && listenerPid() !== undefined; i++) await sleep(200);
  const stuck = listenerPid();
  if (stuck !== undefined) {
    signal(stuck, "SIGKILL");
    await sleep(500);
  }
}

// @unit dev.start-new Start `pane-ade` detached from this session, logging to the temp log file
function startNew(args: string[]): void {
  const log = openSync(logFile, "w");
  const child = spawn(["bun", "run", "pane-ade", ...args], {
    cwd: root,
    detached: true,
    stdin: "ignore",
    stdout: log,
    stderr: log,
  });
  child.unref();
  closeSync(log);
  writeFileSync(pidFile, String(child.pid));
  console.log(`pane-ade started (pid ${child.pid}), log: ${logFile}`);
}

// @unit dev.restart Rebuild, then hand the swap to a detached process, or stop the server only
async function main(args: string[]): Promise<void> {
  if (args[0] === SWAP) {
    // @call dev.stop-old Signal the old server's process group (or its pid) and wait for the port to free
    await stopOld();
    // @call dev.start-new Start `pane-ade` detached from this session, logging to the temp log file
    startNew(args.slice(1));
    return;
  }
  if (args[0] === STOP) {
    // @call dev.stop-old Signal the old server's process group (or its pid) and wait for the port to free
    await stopOld();
    return;
  }
  // Build while the old server still runs: a failed build leaves it untouched.
  const build = spawnSync("bun", ["run", "build"], { cwd: root, stdio: "inherit" });
  if (build.status !== 0) process.exit(build.status ?? 1);
  // The swap outlives this process and its terminal, so it cannot report back: read the log.
  const swap = spawn(["bun", import.meta.path, SWAP, ...args], {
    cwd: root,
    detached: true,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  swap.unref();
  console.log(`swap started; the old server stops now. Follow it with: tail -f ${logFile}`);
}

await main(process.argv.slice(2));
