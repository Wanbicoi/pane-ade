import { describe, expect, test } from "bun:test";
import { validateKeymap } from "@pane-ade/core/keymap";
import { BUILTIN_CATALOG, DEFAULT_BINDINGS } from "./index.ts";

const isCommandId = (id: string): boolean => BUILTIN_CATALOG.commands.isCommandId(id);
const validateCommandArgs = (id: string, args: Record<string, unknown> | undefined): void =>
  BUILTIN_CATALOG.commands.validateArgs(id, args);
const defaultKeymap = () =>
  validateKeymap(undefined, BUILTIN_CATALOG.commands, DEFAULT_BINDINGS).keymap;

describe("isCommandId", () => {
  test("accepts every id in the catalog", () => {
    for (const command of BUILTIN_CATALOG.commands.commands) {
      expect(isCommandId(command.id)).toBe(true);
    }
  });

  test("rejects unknown and empty ids", () => {
    expect(isCommandId("workspace.activateSlot")).toBe(true);
    expect(isCommandId("workspace.nope")).toBe(false);
    expect(isCommandId("")).toBe(false);
    expect(isCommandId("toString")).toBe(false);
  });

  test("exposes the same ids through the registry", () => {
    expect(BUILTIN_CATALOG.commands.isCommandId("search.open")).toBe(true);
    expect(BUILTIN_CATALOG.commands.isCommandId("search.close")).toBe(false);
  });
});

describe("validateCommandArgs", () => {
  test("accepts workspace.activateSlot indexes 1 through 9", () => {
    for (let index = 1; index <= 9; index += 1) {
      expect(() => validateCommandArgs("workspace.activateSlot", { index })).not.toThrow();
    }
  });

  test("rejects missing, non-integer, and out-of-range indexes", () => {
    for (const args of [
      undefined,
      {},
      { index: 0 },
      { index: 10 },
      { index: -1 },
      { index: 1.5 },
      { index: Number.NaN },
      { index: "1" },
    ]) {
      expect(() => validateCommandArgs("workspace.activateSlot", args)).toThrow(/index.*1-9|1-9/);
    }
  });

  test("ignores args for commands without a validator", () => {
    expect(() => validateCommandArgs("pane.close", { anything: true })).not.toThrow();
    expect(() => validateCommandArgs("not.a.command", { index: 0 })).not.toThrow();
  });

  test("the registry delegates to the same validators", () => {
    expect(() =>
      BUILTIN_CATALOG.commands.validateArgs("workspace.activateSlot", { index: 3 }),
    ).not.toThrow();
    expect(() =>
      BUILTIN_CATALOG.commands.validateArgs("workspace.activateSlot", { index: 0 }),
    ).toThrow();
  });
});

describe("command metadata", () => {
  const GROUPS = new Set([
    "search",
    "pane",
    "terminal",
    "workspace",
    "floating",
    "keymap",
    "layout",
    "tab",
    "stack",
    "explorer",
    "navigator",
    "theme",
  ]);

  test("every command uses a known first-party group", () => {
    for (const command of BUILTIN_CATALOG.commands.commands) {
      expect(GROUPS.has(command.group)).toBe(true);
    }
  });

  test("pane commands are composed from their manifests", () => {
    expect(isCommandId("search.open")).toBe(true);
    expect(isCommandId("pane.newEditor")).toBe(true);
    expect(isCommandId("pane.newImage")).toBe(true);
    expect(isCommandId("pane.newVideo")).toBe(true);
    expect(isCommandId("pane.newTerminal")).toBe(true);
    expect(isCommandId("pane.newList")).toBe(true);
    expect(isCommandId("pane.toggleMax")).toBe(true);
    expect(isCommandId("terminal.restart")).toBe(true);
  });
});

describe("default keymap", () => {
  test("every default binding resolves against the real catalog", () => {
    for (const binding of Object.values(DEFAULT_BINDINGS)) {
      if (binding === null) continue;
      const command = typeof binding === "string" ? binding : binding.command;
      expect(isCommandId(command)).toBe(true);
    }
  });

  test("builds the normalized default config", () => {
    const keymap = defaultKeymap();
    expect(keymap.leader).toBe("ctrl+b");
    expect(keymap.timeoutMs).toBe(5000);
    expect(keymap.bindings["ctrl+b /"]).toEqual({
      command: "search.open",
      args: { kind: "text" },
    });
    expect(keymap.bindings["ctrl+b f f"]).toEqual({
      command: "search.open",
      args: { kind: "file" },
    });
    expect(keymap.bindings["ctrl+b f w"]).toEqual({ command: "search.workspaces" });
    expect(keymap.bindings["ctrl+b |"]).toEqual({ command: "pane.splitRight" });
    expect(keymap.bindings["ctrl+b \\"]).toEqual({ command: "pane.splitRight" });
    expect(keymap.bindings["ctrl+b m"]).toEqual({ command: "pane.toggleMax" });
    expect(keymap.bindings["ctrl+b u r"]).toEqual({ command: "tab.rename" });
    expect(keymap.bindings["ctrl+b u shift+r"]).toEqual({ command: "workspace.rename" });
    expect(keymap.bindings["ctrl+b ?"]).toEqual({ command: "keymap.showHelp" });
    expect(keymap.bindings["ctrl+shift+p"]).toEqual({ command: "search.open" });
  });
});
