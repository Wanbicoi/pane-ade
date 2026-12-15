import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { bundlingPlugin } from "./helper-bundle.ts";

const ROOT = join(import.meta.dir, "../..");

async function bundle(): Promise<string> {
  const built = await Bun.build({
    entrypoints: [join(ROOT, "scripts/build/host-entry.ts")],
    root: ROOT,
    target: "bun",
    plugins: [(await bundlingPlugin()).plugin],
  });
  expect(built.success).toBe(true);
  return (await Promise.all(built.outputs.map((output) => output.text()))).join("\n");
}

describe("the helper program (host-entry.ts)", () => {
  test("carries no way to download or ship an agent program", async () => {
    const code = await bundle();
    expect(code).not.toContain("downloadCodex");
    expect(code).not.toContain("codex-program");
    expect(code).not.toContain("github.com/openai/codex");
  });

  test("its build id, a hash of this bundle (host.ts), covers the agent commands, so a helper from before them is refused", async () => {
    const code = await bundle();
    expect(code).toContain("agent-claude");
    expect(code).toContain("agent-codex");
  });
});
