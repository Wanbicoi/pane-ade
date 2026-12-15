import { describe, expect, test } from "bun:test";
import { resolveSettings } from "@anthropic-ai/claude-agent-sdk";
import { applyManagedPolicyEnv } from "./managed-policy.ts";

describe("applyManagedPolicyEnv", () => {
  test("puts the policy's variables into the environment, over what was there", async () => {
    const env: Record<string, string | undefined> = { KEPT: "1", ANTHROPIC_BASE_URL: "old" };
    await applyManagedPolicyEnv(
      async () => ({ effective: { env: { ANTHROPIC_BASE_URL: "https://gateway" } } }),
      env,
    );
    expect(env).toEqual({ KEPT: "1", ANTHROPIC_BASE_URL: "https://gateway" });
  });

  test("a policy with no variables changes nothing", async () => {
    const env: Record<string, string | undefined> = { KEPT: "1" };
    await applyManagedPolicyEnv(async () => ({ effective: {} }), env);
    expect(env).toEqual({ KEPT: "1" });
  });

  test("a policy that cannot be read leaves the agent running without it", async () => {
    const env: Record<string, string | undefined> = { KEPT: "1" };
    await applyManagedPolicyEnv(async () => {
      throw new Error("EMFILE");
    }, env);
    expect(env).toEqual({ KEPT: "1" });
  });

  test("this machine's policy, resolved by the SDK itself, is what lands in the environment", async () => {
    const policy = await resolveSettings({ settingSources: [] });
    const env: Record<string, string | undefined> = {};
    await applyManagedPolicyEnv(undefined, env);
    expect(env).toEqual(policy.effective.env ?? {});
  });
});
