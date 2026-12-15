import { describe, expect, test } from "bun:test";
import { acpPaneDefinition } from "./pane.ts";

describe("duplicating an agent chat pane", () => {
  test("a copy keeps the backend and directory but not the session to continue", () => {
    const source = {
      cwd: "/work",
      session: "old-session",
      backend: { command: "opencode", args: ["acp"], env: {} },
    };
    expect(acpPaneDefinition.duplicateConfig?.(source)).toEqual({
      cwd: "/work",
      backend: { command: "opencode", args: ["acp"], env: {} },
    });
  });
});
