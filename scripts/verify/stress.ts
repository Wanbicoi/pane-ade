#!/usr/bin/env bun
// @unit verify.stress Run the test suite repeatedly while the CPUs are busy
// Races between processes stay hidden on an idle machine and show up
// when the scheduler is starved: a reply and its first event arriving in one
// read, a write to a peer that just exited. This runs the parallel suite
// several times beside one busy loop per core and fails on any red run.
import { cpus } from "node:os";
import { parsePositiveInt } from "@pane-ade/core";
import { runCaptured } from "../lib/process.ts";
import { envWithoutGitHook } from "./clean-env.ts";

const RUNS = parsePositiveInt("STRESS_RUNS", process.env.STRESS_RUNS ?? 3);

const burners = Array.from({ length: cpus().length }, () =>
  Bun.spawn(["sh", "-c", "while :; do :; done"], { stdout: "ignore", stderr: "ignore" }),
);

let failed = 0;
try {
  for (let run = 1; run <= RUNS; run += 1) {
    const { ok, stdout, stderr, ms } = await runCaptured(["bun", "test", "--parallel=4"], {
      env: envWithoutGitHook(),
    });
    console.log(`${ok ? "pass" : "FAIL"} stress run ${run}/${RUNS} (${(ms / 1000).toFixed(0)}s)`);
    if (!ok) {
      failed += 1;
      console.error(`${stdout}${stderr}`.split("\n").slice(-60).join("\n"));
    }
  }
} finally {
  for (const burner of burners) burner.kill();
}
process.exit(failed === 0 ? 0 : 1);
