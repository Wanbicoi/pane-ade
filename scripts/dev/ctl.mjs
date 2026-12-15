import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../../packages/apps/cli/bin/pane-ade.ts", import.meta.url));

export function ctl(path, input) {
  const args = ["ctl", "call", path];
  if (input !== undefined) args.push(JSON.stringify(input));
  let run = spawnSync("pane-ade", args, { encoding: "utf8" });
  // NOTE: `pane-ade` can be a shell function, invisible here: fall back to this checkout's CLI.
  if (run.error) run = spawnSync("bun", [CLI, ...args], { encoding: "utf8" });
  if (run.status !== 0) {
    console.error(`pane-ade ctl call ${path} failed:\n${run.error ?? run.stderr ?? run.stdout}`);
    process.exit(1);
  }
  return run.stdout.trim() ? JSON.parse(run.stdout) : null;
}
