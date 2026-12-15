import {
  type CommandMeta,
  parseWithSchema,
  type UserCommand,
  userCommandsConfigSchema,
} from "@pane-ade/core";
import type { CommandHandler } from "@pane-ade/sdk/client";
import { runCommand } from "./workbench.ts";

const USER_COMMAND_GROUP = "user";

// @unit ui.sync-user-commands Register the config's user commands beside the panes' commands
// The server already dropped the ones that cannot run, so a section that fails to parse
// here only means an older or newer server: register none. Each sync first removes the
// commands the last one added, so an edited config replaces them whole. Returns the ids it added.
export function syncUserCommands(
  commands: Record<string, CommandHandler>,
  commandMeta: CommandMeta[],
  previous: readonly string[],
  raw: unknown,
): string[] {
  for (const id of previous) delete commands[id];
  const gone = new Set(previous);
  commandMeta.splice(0, commandMeta.length, ...commandMeta.filter((meta) => !gone.has(meta.id)));
  const known = new Set(commandMeta.map((meta) => meta.id));
  const parsed: UserCommand[] = parseWithSchema(userCommandsConfigSchema, raw) ?? [];
  const added: string[] = [];
  for (const command of parsed) {
    if (known.has(command.id)) continue;
    known.add(command.id);
    added.push(command.id);
    commands[command.id] = () => runCommand(command.command, command.args);
    commandMeta.push({
      id: command.id,
      title: command.title,
      group: USER_COMMAND_GROUP,
      keywords: command.keywords,
    });
  }
  return added;
}
