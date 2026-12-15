import { setSelfCommand } from "@pane-ade/loader/self-command";

/** A command of the program other than the CLI; each loads only what it runs. */
const COMMANDS: Readonly<Record<string, () => Promise<unknown>>> = {
  child: () => import("./child.ts"),
  "agent-claude": async () =>
    (await import("@pane-ade/panes-acp/claude-adapter")).runClaudeAdapter(),
  "agent-codex": async () => {
    // The adapter reads its own arguments, which start after the command.
    process.argv.splice(2, 1);
    await (await import("@pane-ade/panes-acp/codex-adapter")).runCodexAdapter();
  },
};

/**
 * @public Runs the program, whatever starts it: the source (`pane-ade.ts`) or the compiled binary.
 * `self` is how this program starts itself again, which a pane's child process uses.
 */
export async function runProgram(self: readonly string[]): Promise<void> {
  setSelfCommand(self);
  const command = process.argv[2] ?? "";
  await (Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : () => import("./cli.ts"))?.();
}
