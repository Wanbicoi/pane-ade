import { serveAcp } from "@agentclientprotocol/claude-agent-acp";
import { applyManagedPolicyEnv } from "./managed-policy.ts";

// @unit acp.run-claude-adapter Serve the Claude agent adapter on this process's standard input and output
// What `claude-agent-acp` does, from the adapter's library, so the program can carry it as one
// more command of its own (`<program> agent-claude`) instead of shipping a second one.
// Standard output is the ACP stream, so every other print goes to standard error.
/** @public Run by the program's and the helper's `agent-claude` command, which knip does not follow. */
export async function runClaudeAdapter(): Promise<void> {
  // @call acp.apply-managed-policy-env Give the agent the machine policy's variables
  await applyManagedPolicyEnv();
  console.log = console.error;
  console.info = console.error;
  console.warn = console.error;
  console.debug = console.error;
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
  });
  const adapter = serveAcp(undefined, { protocols: "auto" });
  const stop = async (): Promise<void> => {
    await adapter.dispose().catch((error: unknown) => {
      console.error("Error during cleanup:", error);
    });
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  await adapter.closed;
  await stop();
}
