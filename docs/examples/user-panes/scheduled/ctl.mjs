import { spawnSync } from "node:child_process";

function executable() {
  const source = process.env.PANE_ADE_SELF;
  if (source === undefined) return ["pane-ade"];
  const command = JSON.parse(source);
  if (
    !Array.isArray(command) ||
    command.length === 0 ||
    !command.every((part) => typeof part === "string" && part.length > 0)
  ) {
    throw new Error("PANE_ADE_SELF must be a non-empty JSON array of command arguments");
  }
  return command;
}

export function ctl(path, input) {
  const args = ["ctl", "call", path];
  if (input !== undefined) args.push(JSON.stringify(input));
  const [command, ...prefix] = executable();
  const result = spawnSync(command, [...prefix, ...args], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(
      `pane-ade ctl call ${path} failed:\n${result.error?.message ?? result.stderr ?? result.stdout}`,
    );
  }
  return result.stdout.trim() ? JSON.parse(result.stdout) : null;
}
