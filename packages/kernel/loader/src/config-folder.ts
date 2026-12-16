import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { localConfigPath } from "@pane-ade/core/config";
import type { CommandRunner } from "@pane-ade/sdk/server";

// NOTE: The local config holds this machine's own settings, so the repo never records it.
const GITIGNORE = `node_modules/
data/
diagnostics.log
${basename(localConfigPath("."))}
`;

type RepoStatus = "created" | "exists" | "unavailable";

// @unit loader.ensure-config-repo Make the config folder a git repository
// Recovery relies on version control: an agent can break a pane, and
// \`git revert\` is the way back. Without git installed this reports
// "unavailable" and the rest keeps working.
export function ensureConfigRepo(configDir: string, runner: CommandRunner): RepoStatus {
  if (existsSync(join(configDir, ".git"))) return "exists";
  try {
    const init = runner.run("git", ["init", "-q"], { cwd: configDir });
    if (init.exitCode !== 0) return "unavailable";
  } catch {
    return "unavailable";
  }
  const ignore = join(configDir, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, GITIGNORE);
  return "created";
}
