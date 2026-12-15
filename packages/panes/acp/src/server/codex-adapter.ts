/// <reference path="./codex-acp.d.ts" />
// @unit acp.run-codex-adapter Serve the Codex agent adapter on this process's standard input and output
// What `codex-acp` does when it runs, as one more command of the program (`<program> agent-codex`).
// The adapter runs when imported and starts the `codex` that `CODEX_PATH` names.
/** @public Run by the program's `agent-codex` command, which knip does not follow. */
export async function runCodexAdapter(): Promise<void> {
  await import("@agentclientprotocol/codex-acp");
}
