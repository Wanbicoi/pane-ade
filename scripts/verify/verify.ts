#!/usr/bin/env bun
/**
 * Fast gate; `--full` adds the slow deprecation check and a stress run of the tests, `--commit` runs only the tests affected by the changed files, `--only <step>` runs one step by name.
 * The checks are independent, so they run concurrently and their output is
 * buffered: a passing step prints one line, a failing step prints its full
 * output. The tests follow once the checks pass: they spawn real child
 * processes and PTYs, which time out when typecheck, knip and the rest compete
 * for the same cores. Same coverage as running the steps one after another.
 * Runs from every worktree and chat session take turns in one machine-wide queue
 * (`--only` is exempt), and a working tree that already passed exits at once. A tree
 * that differs from a passed one only in docs no test reads skips the test step.
 * `VERIFY_QUEUE_WAIT_SECONDS` sets the wait ceiling (default 480; exit code 75
 * means retry), `VERIFY_NO_CACHE=1` ignores the pass cache.
 */
import { runCaptured } from "../lib/process.ts";
import { enterQueue, QUEUE_BUSY_EXIT } from "../lib/queue.ts";
import { envWithoutGitHook } from "./clean-env.ts";
import { docsOnlySincePass } from "./docs-only.ts";
import { isCovered, recordPass, type VerifyMode, workingTreeHash } from "./pass-cache.ts";

const gen = (name: string): string[] => ["bun", `scripts/gen/${name}.ts`, "--check"];
const check = (name: string): string[] => ["bun", `scripts/check/${name}.ts`];

/** Each step is a command; the name is what a failing gate prints and `--only` takes. */
const STEPS: Record<string, string[]> = {
  lint: ["bunx", "biome", "check", "."],
  typecheck: ["bun", "run", "--filter=@pane-ade/*", "typecheck"],
  "typecheck:scripts": ["bun", "check", "-p", "scripts/tsconfig.json"],
  knip: ["bunx", "knip"],
  architecture: [
    "bunx",
    "depcruise",
    "packages",
    "--config",
    "scripts/check/dependency-cruiser.cjs",
  ],
  layers: check("layers"),
  "core-browser": check("core-browser"),
  "kernel-vocabulary": check("kernel-vocabulary"),
  "react-rules": check("react-rules"),
  "boolean-params": check("boolean-params"),
  "raw-controls": check("raw-controls"),
  "pane-workspace": check("pane-workspace"),
  "catalog-parity": check("catalog-parity"),
  casts: check("casts"),
  services: check("services"),
  requires: check("requires"),
  "theme-slots": check("theme-slots"),
  registry: gen("registry"),
  "pane-api": gen("pane-api"),
  "css-hooks": gen("css-hooks"),
  themes: gen("themes"),
  icons: gen("icons"),
  "config-docs": gen("config-docs"),
  examples: ["bun", "scripts/verify/examples.ts"],
  docs: ["bun", "scripts/cdoc/cli.ts", "check"],
};

/** Slow or machine-hungry steps that only `--full` (pre-push) runs. */
const FULL_STEPS: Record<string, string[]> = {
  deprecated: check("deprecated"),
};

// NOTE: Runs after the checks, with the machine to itself.
const TEST_STEP = "test";

interface StepResult {
  readonly name: string;
  readonly ok: boolean;
  readonly output: string;
  readonly ms: number;
}

// `test:changed` is `--commit`'s stand-in for `test`.
const TEST_COMMANDS: Record<string, string[]> = {
  test: ["bun", "test", "--parallel=4"],
  // Isolated like `test`: a partial mock.module in one file breaks the others in a shared process.
  "test:changed": ["bun", "test", "--changed", "--isolate"],
  stress: ["bun", "scripts/verify/stress.ts"],
};

async function run(name: string): Promise<StepResult> {
  const cmd = TEST_COMMANDS[name] ?? STEPS[name] ?? FULL_STEPS[name];
  if (!cmd) throw new Error(`unknown verify step: ${name}`);
  const { ok, stdout, stderr, ms } = await runCaptured(cmd, { env: envWithoutGitHook() });
  const result = { name, ok, output: stdout + stderr, ms };
  console.log(`${ok ? "pass" : "FAIL"} ${name} (${(ms / 1000).toFixed(1)}s)`);
  return result;
}

// `deprecated` re-type-checks every tsconfig (about a minute) and rarely
// fails, so it only runs with --full (pre-push).
const full = process.argv.includes("--full");
// NOTE: `--commit` is the pre-commit gate. The full suite is the slowest step (longer
// than all the other steps together) and its watch/worktree cases flake on a
// loaded machine, so it runs only the tests affected by the staged changes
// instead. The full suite and the stress run stay on pre-push.
const commit = process.argv.includes("--commit");
// `--only <step>` runs one step by name, without the tests.
const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex === -1 ? null : process.argv[onlyIndex + 1];
const all = full ? { ...STEPS, ...FULL_STEPS } : STEPS;
const steps = only ? [only] : Object.keys(all);

const mode: VerifyMode = commit ? "commit" : full ? "full" : "default";
const useCache = only === null && process.env.VERIFY_NO_CACHE !== "1";
let tree: string | undefined;

/** True when this working tree already passed a run at least as thorough as this one. */
async function alreadyPassed(): Promise<boolean> {
  if (!useCache) return false;
  tree = await workingTreeHash();
  return await isCovered(tree, mode);
}

/** The queue's wait ceiling in ms; a bad value fails fast instead of waiting forever. */
function waitCeilingMs(): number {
  const raw = process.env.VERIFY_QUEUE_WAIT_SECONDS ?? "480";
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) {
    console.error(`VERIFY_QUEUE_WAIT_SECONDS must be a number of seconds, got "${raw}"`);
    process.exit(1);
  }
  return seconds * 1000;
}

if (await alreadyPassed()) {
  console.log("verify already passed for this tree");
  process.exit(0);
}

let lastNote = Number.NEGATIVE_INFINITY;
const entry =
  only === null
    ? await enterQueue({
        label: mode,
        maxWaitMs: waitCeilingMs(),
        onWait: (ahead, waitedMs) => {
          // One line every 5s keeps a background log short.
          if (waitedMs - lastNote < 5000) return;
          lastNote = waitedMs;
          const since = Math.round((Date.now() - ahead.startedAt) / 1000);
          console.log(
            `queued behind ${ahead.cwd} (${ahead.label}, ${since}s in; waited ${Math.round(waitedMs / 1000)}s)`,
          );
        },
      })
    : undefined;
if (entry !== undefined && !entry.ok) {
  console.error(`verify queue busy, retry: still behind ${entry.ahead.cwd}`);
  process.exit(QUEUE_BUSY_EXIT);
}

// The run ahead of us may have verified this very tree while we waited.
if (entry !== undefined && (await alreadyPassed())) {
  entry.turn.release();
  console.log("verify already passed for this tree");
  process.exit(0);
}

const results = await Promise.all(steps.map(run));
// A failing check ends the run early: tests would only add a minute of waiting.
if (!only && results.every((result) => result.ok)) {
  const docsPass = tree === undefined || commit ? undefined : await docsOnlySincePass(tree, mode);
  if (docsPass === undefined) results.push(await run(commit ? "test:changed" : TEST_STEP));
  else console.log(`skip test: only docs changed since passed tree ${docsPass.slice(0, 8)}`);
}
const failed = results.filter((result) => !result.ok);

const NOISE = /typecheck: (✓ No type errors|Exited with code 0)/;
const withoutNoise = (output: string): string =>
  output
    .split("\n")
    .filter((line) => !NOISE.test(line))
    .join("\n");

for (const result of failed) {
  console.error(`\n=== ${result.name} ===\n${withoutNoise(result.output)}`);
}
if (failed.length > 0) {
  // NOTE: The full output of a failing step is long; the names of its failing tests go last, where a tail shows them.
  const failingTests = failed.flatMap((result) =>
    result.output.split("\n").filter((line) => line.startsWith("(fail) ")),
  );
  if (failingTests.length > 0) console.error(`\n${failingTests.join("\n")}`);
  console.error(`\nverify failed: ${failed.map((result) => result.name).join(", ")}`);
  process.exit(1);
}

// NOTE: The stress run needs the machine to itself, so it follows the parallel steps.
if (full && !commit) {
  const stress = await run("stress");
  if (!stress.ok) {
    console.error(`\n=== stress ===\n${stress.output}`);
    console.error("\nverify failed: stress");
    process.exit(1);
  }
}
if (tree !== undefined) await recordPass(tree, mode);
console.log("verify passed");
