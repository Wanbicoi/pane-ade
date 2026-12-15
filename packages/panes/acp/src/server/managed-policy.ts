import { resolveSettings } from "@anthropic-ai/claude-agent-sdk";
import { errorMessage } from "@pane-ade/sdk";

type Resolve = (options: { settingSources: [] }) => Promise<{
  effective: { env?: Record<string, string> };
}>;

// @unit acp.apply-managed-policy-env Put the machine policy's environment variables into this process's environment
// What `claude-agent-acp` does before it serves, which its library entry does not: the machine's
// managed policy (the managed-settings file, the macOS profile, the Windows registry) can set
// variables the agent needs, such as a gateway URL. Best-effort: a policy that cannot be read
// leaves the agent running without it, and the report goes to standard error, which is not the ACP stream.
/** @public Run by `runClaudeAdapter`; tested directly with a stand-in for the SDK. */
export async function applyManagedPolicyEnv(
  resolve: Resolve = resolveSettings,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  let policy: Awaited<ReturnType<Resolve>>;
  try {
    policy = await resolve({ settingSources: [] });
  } catch (error) {
    console.error(`Failed to resolve managed policy settings: ${errorMessage(error)}`);
    return;
  }
  for (const [key, value] of Object.entries(policy.effective.env ?? {})) env[key] = value;
}
