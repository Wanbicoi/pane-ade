/*
 * The one program a host runs: the helper, or, given `agent-claude` or `agent-codex`, the Claude or
 * Codex agent adapter (`<helper> agent-claude`). One compiled program carries all three, so a host is
 * sent one file and holds one Bun runtime.
 *
 * The program carries a ripgrep (`helper-ripgrep.ts`), which search on the host runs, and never carries or downloads an agent program: the adapters run the `claude` or
 * `codex` the host's user has installed, which the server names in `CLAUDE_CODE_EXECUTABLE` or
 * `CODEX_PATH`. Nothing here may import `codex-program.ts` (`host-entry.test.ts` checks the bundle).
 */
import { main } from "../../packages/kernel/host/src/helper-main.ts";
import { runClaudeAdapter } from "../../packages/panes/acp/src/server/claude-adapter.ts";
import { runCodexAdapter } from "../../packages/panes/acp/src/server/codex-adapter.ts";
import { unpackEmbeddedRipgrep } from "./helper-ripgrep.ts";

interface Command {
  run(): Promise<void>;
  /** The program keeps running after `run` returns, for as long as its input is open. */
  serves?: boolean;
}

const COMMANDS: Readonly<Record<string, Command>> = {
  "agent-claude": { run: runClaudeAdapter },
  "agent-codex": {
    // The adapter reads its own arguments, which start after the command.
    run: () => {
      process.argv.splice(2, 1);
      return runCodexAdapter();
    },
    serves: true,
  },
};

const command: Command = COMMANDS[process.argv[2] ?? ""] ?? {
  run: () => main({ unpackRipgrep: unpackEmbeddedRipgrep }),
};
await command.run();
if (command.serves !== true) process.exit(0);
