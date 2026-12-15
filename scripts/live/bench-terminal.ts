#!/usr/bin/env bun
// @unit bench.terminal-output Measure PTY bulk-output cost in process, coalesced, and as a child process
// Runs a large `seq` through a real PTY and reports frames, bytes and
// kernel event-loop lag. Each frame is JSON-encoded the way the WebSocket push
// is, so the numbers track what the kernel pays per frame. The child mode runs
// the terminal behind the stdio service channel, which is the configuration the
// P5 gate in docs/plans/child-process-panes.md is decided on.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePositiveInt } from "@pane-ade/core";
import { setSelfCommand } from "../../packages/kernel/loader/src/self-command.ts";
import { supervisePane } from "../../packages/kernel/loader/src/supervisor.ts";
import { TerminalManager } from "../../packages/panes/terminal/src/server/index.ts";
import {
  TERMINAL_CONTRACT,
  type TerminalService,
} from "../../packages/panes/terminal/src/shared/contract/index.ts";
import { bunCommandRunner } from "../../packages/sdk/src/server/command.ts";
import { remoteService } from "../../packages/sdk/src/server/endpoint.ts";
import { createLocalHost } from "../../packages/sdk/src/server/index.ts";
import { enterQueue, QUEUE_BUSY_EXIT } from "../lib/queue.ts";

type TerminalDb = ConstructorParameters<typeof TerminalManager>[0];

// A pane's child starts as the program's `child` command, so the bench says where the program is.
setSelfCommand([
  process.execPath,
  join(import.meta.dir, "../../packages/apps/cli/bin/pane-ade.ts"),
]);

const LINES = parsePositiveInt("BENCH_LINES", process.env.BENCH_LINES ?? 400_000);
const SAMPLE_MS = 2;

function stubDb(): TerminalDb {
  const chain: unknown = new Proxy(() => chain, {
    get: (_target, property) => (property === "execute" ? () => Promise.resolve([]) : () => chain),
    apply: () => chain,
  });
  // rules: TS-04 exception — the bench fakes a kysely chain with a proxy, which
  // no structural type can describe; remove when TerminalManager takes a store
  // interface a fake can implement.
  return chain as TerminalDb;
}

interface Result {
  mode: string;
  frames: number;
  bytes: number;
  ms: number;
  lagP99: number;
  lagMax: number;
}

interface Backend {
  service: TerminalService;
  cleanup(): Promise<void>;
}

function inProcess(coalesce: false | undefined): Backend {
  const manager = new TerminalManager(stubDb(), { shell: () => null }, coalesce, {
    now: Date.now,
    hostFor: async () => createLocalHost(),
  });
  return { service: manager, cleanup: async () => manager.closeAll() };
}

async function child(): Promise<Backend> {
  const dataDir = mkdtempSync(join(tmpdir(), "pane-ade-bench-terminal-"));
  const supervised = supervisePane({
    id: "terminal",
    serverEntry: join(import.meta.dir, "../../packages/panes/terminal/src/server/child.ts"),
    dataDir,
    cwd: dataDir,
    declared: { provides: ["terminal"], requires: [] },
    bridge: async () => ({
      listWorkspaces: async () => [],
      resolveInWorkspace: async (_i, p) => p,
      systemDatabasePath: async () => ":memory:",
    }),
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
  });
  await supervised.ready();
  const service = remoteService<TerminalService>(
    TERMINAL_CONTRACT,
    supervised.serviceEndpoint("terminal"),
  );
  return { service, cleanup: () => supervised.dispose() };
}

async function run(mode: string, backend: Backend): Promise<Result> {
  const { service } = backend;
  let frames = 0;
  let bytes = 0;
  const lags: number[] = [];
  let last = performance.now();
  const sampler = setInterval(() => {
    const now = performance.now();
    lags.push(Math.max(0, now - last - SAMPLE_MS));
    last = now;
  }, SAMPLE_MS);

  const done = new Promise<void>((resolve) => {
    service.onExit(() => resolve());
  });
  service.onOutput(({ paneId, data, seq }) => {
    frames += 1;
    bytes += data.length;
    JSON.stringify({ method: "terminal.output", params: { paneId, data, seq } });
  });

  const started = performance.now();
  await service.start("bench", {
    cwd: process.cwd(),
    argv: ["sh", "-c", `seq 1 ${LINES}`],
    cols: 120,
    rows: 32,
  });
  await done;
  const ms = performance.now() - started;
  clearInterval(sampler);
  await backend.cleanup();

  lags.sort((a, b) => a - b);
  return {
    mode,
    frames,
    bytes,
    ms,
    lagP99: lags[Math.floor(lags.length * 0.99)] ?? 0,
    lagMax: lags[lags.length - 1] ?? 0,
  };
}

// Timings taken while the gate's tests run are noise, so the bench shares the gate's queue.
let lastNote = Number.NEGATIVE_INFINITY;
const entry = await enterQueue({
  label: "bench:terminal",
  maxWaitMs: 480_000,
  onWait: (ahead, waitedMs) => {
    if (waitedMs - lastNote < 5000) return;
    lastNote = waitedMs;
    console.log(`queued behind ${ahead.cwd} (${ahead.label})`);
  },
});
if (!entry.ok) {
  console.error(`bench queue busy, retry: still behind ${entry.ahead.cwd}`);
  process.exit(QUEUE_BUSY_EXIT);
}
const results = [];
try {
  results.push(await run("in-process, unbatched", inProcess(false)));
  results.push(await run("in-process, coalesced", inProcess(undefined)));
  results.push(await run("child process, coalesced", await child()));
} finally {
  entry.turn.release();
}
console.table(
  results.map((r) => ({
    mode: r.mode,
    frames: r.frames,
    "frames/s": Math.round(r.frames / (r.ms / 1000)),
    KiB: Math.round(r.bytes / 1024),
    "ms total": Math.round(r.ms),
    "lag p99 ms": Number(r.lagP99.toFixed(1)),
    "lag max ms": Number(r.lagMax.toFixed(1)),
  })),
);

const inproc = results[1];
const remote = results[2];
if (inproc && remote) {
  const slowdown = remote.ms / inproc.ms;
  // One short run per mode swings the time ratio from 0.9x to 1.8x on an unchanged tree, so the
  // ratio is printed for information and only the kernel's event-loop lag decides the gate.
  const pass = remote.lagP99 < 10;
  console.log(
    `P5 gate: child lag p99 ${remote.lagP99.toFixed(1)} ms (< 10): ${pass ? "PASS" : "FAIL"}; child time ${slowdown.toFixed(2)}x the in-process time (advisory, 1.5x on a quiet machine)`,
  );
  process.exitCode = pass ? 0 : 1;
}
