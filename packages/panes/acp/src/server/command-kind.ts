import { isAbsentError, isPermissionError } from "@pane-ade/sdk";
import { join } from "pathe";
import type { AcpCommandKind } from "../shared/index.ts";
import type { AgentFiles } from "./files.ts";

/**
 * NOTE: Skills Claude Code ships inside itself: they have no folder on disk to find.
 * ACP carries no kind for a command, so this is a guess that goes stale as Claude Code adds
 * skills; a skill missing here shows as a plain command.
 */
const BUNDLED_SKILLS: ReadonlySet<string> = new Set([
  "batch",
  "claude-api",
  "debug",
  "fewer-permission-prompts",
  "keybindings-help",
  "loop",
  "run",
  "run-skill-generator",
  "schedule",
  "simplify",
  "update-config",
  "verify",
]);

/** A folder or file that is not there is the answer "no skills"; any other failure is real. */
function ignoreMissing<T>(absent: T): (error: unknown) => T {
  return (error) => {
    if (isAbsentError(error)) return absent;
    throw error;
  };
}

/** Hears of a skill the agent's user may not read, with the path and the error. */
type UnreadableSkill = (path: string, error: unknown) => void;

/**
 * A path the agent's user may not read is a skill the agent cannot load either, so it is left out
 * and reported; it must not hide the skills beside it.
 */
function skipUnreadable<T>(path: string, absent: T, report: UnreadableSkill) {
  return (error: unknown): T => {
    if (!isPermissionError(error)) return ignoreMissing(absent)(error);
    report(path, error);
    return absent;
  };
}

/** The names of the skills in a skills folder: each subfolder that holds a SKILL.md. */
async function skillsIn(
  files: AgentFiles,
  folder: string,
  report: UnreadableSkill,
): Promise<string[]> {
  const entries = await files.list(folder).catch(skipUnreadable(folder, [], report));
  const found = await Promise.all(
    entries.map(async (name) => {
      const file = join(folder, name, "SKILL.md");
      const info = await files.stat(file).catch(skipUnreadable(file, undefined, report));
      return info?.isFile ? name : undefined;
    }),
  );
  return found.filter((name) => name !== undefined);
}

// @unit acp.skills-on-disk Find the skills the user and the project keep on disk
// A skill is a folder with a SKILL.md in the project's or the user's skills folder,
// on the machine the agent runs on. One the agent's user cannot read (a link into another
// user's home, say) is skipped and reported, so the others still show.
export async function skillsOnDisk(
  files: AgentFiles,
  cwd: string,
  report: UnreadableSkill = () => undefined,
): Promise<ReadonlySet<string>> {
  const folders = [join(cwd, ".claude", "skills"), join(files.home, ".claude", "skills")];
  return new Set(
    (await Promise.all(folders.map((folder) => skillsIn(files, folder, report)))).flat(),
  );
}

// @unit acp.command-kind Tell a skill, an MCP prompt and a command apart
// A skill is a folder with a SKILL.md, a skill a plugin brings as `plugin:name`, or one Claude
// Code bundles. ACP names no kind, so this is a guess from names and folders.
export function commandKind(name: string, onDisk: ReadonlySet<string>): AcpCommandKind {
  if (name.startsWith("mcp:")) return "mcp";
  if (name.includes(":") || onDisk.has(name) || BUNDLED_SKILLS.has(name)) return "skill";
  return "command";
}
