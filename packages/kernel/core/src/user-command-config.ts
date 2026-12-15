import { z } from "zod";
import type { CommandRegistry } from "./commands.ts";
import { errorMessage } from "./errors.ts";

const MAX_USER_COMMANDS = 128;

const userCommandSchema = z.strictObject({
  id: z
    .string("must be a string")
    .regex(/^user\.[A-Za-z0-9][\w.-]*$/, 'must start with "user." and name the command')
    .meta({
      description:
        "The id of the new command, always starting with `user.`. Bar entries and keymap bindings use it; it must not repeat another command.",
    }),
  title: z.string("must be a string").min(1, "must not be empty").meta({
    description: "The name search and the keymap help show for the command.",
  }),
  command: z.string("must name a command").min(1, "must name a command").meta({
    description: "The command it runs. A command nobody registered is skipped with a warning.",
  }),
  args: z.record(z.string(), z.unknown()).default({}).meta({
    description:
      "Arguments passed to the command; the command decides which keys it reads. `pane.new` reads `type`, `config` and `placement` (`replace`, `tab`, `split` or `float`), the pane to open and where; `pane.newTerminal` reads `argv`, `title` and `cwd`; `pane.newAcp` reads `agent`, `backend`, `cwd` and `options`, the option values the chat selects at start; `explorer.open` reads `cwd`, a folder to show in an explorer, and `reveal`.",
  }),
  keywords: z.array(z.string().min(1)).default([]).meta({
    description: "Extra words search matches besides the title.",
  }),
});

export type UserCommand = z.output<typeof userCommandSchema>;

export const userCommandsConfigSchema = z
  .array(userCommandSchema)
  .max(MAX_USER_COMMANDS, `at most ${MAX_USER_COMMANDS} user commands`)
  .meta({
    description:
      "Your own commands. Each one runs a registered command with fixed arguments, shows in search under `>` and can be named by a bar entry or a keymap binding.",
  });

interface ResolvedUserCommands {
  commands: UserCommand[];
  warnings: string[];
}

// @unit core.resolve-user-commands Keep the user commands that can run
// A command whose id repeats a registered command or an earlier user command,
// whose target is not registered, or whose args the target rejects is skipped
// with a warning; the rest still load.
export function resolveUserCommands(
  commands: readonly UserCommand[],
  registry: CommandRegistry,
): ResolvedUserCommands {
  const kept: UserCommand[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const command of commands) {
    const skip = (reason: string) =>
      warnings.push(`userCommands "${command.id}" skipped: ${reason}`);
    if (registry.isCommandId(command.id) || seen.has(command.id)) {
      skip("the id is already used by another command");
      continue;
    }
    if (!registry.isCommandId(command.command)) {
      skip(`"${command.command}" is not a registered command`);
      continue;
    }
    try {
      registry.validateArgs(command.command, command.args);
    } catch (error) {
      skip(errorMessage(error));
      continue;
    }
    seen.add(command.id);
    kept.push(command);
  }
  return { commands: kept, warnings };
}
