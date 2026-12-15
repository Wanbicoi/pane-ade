import { describe, expect, test } from "bun:test";
import { BUILTIN_CATALOG } from "./index.ts";

describe("composition/shared BUILTIN_CATALOG", () => {
  test("composes kernel and built-in panes", () => {
    for (const type of ["agents", "workspaces", "terminal", "editor", "web"]) {
      expect(BUILTIN_CATALOG.panes).toHaveProperty(type);
    }
  });

  test("composes kernel and pane commands", () => {
    for (const id of ["pane.close", "workspace.activateSlot", "search.open", "terminal.restart"]) {
      expect(BUILTIN_CATALOG.commands.isCommandId(id)).toBe(true);
    }
    expect(BUILTIN_CATALOG.commands.isCommandId("nope.nope")).toBe(false);
  });
});
