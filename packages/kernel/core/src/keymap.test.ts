import { describe, expect, test } from "bun:test";
import type { CommandRegistry } from "./commands.ts";
import { PaneAdeError } from "./errors.ts";
import { type KeyBindingInput, validateKeymap } from "./keymap.ts";

const COMMAND_IDS = new Set([
  "demo.open",
  "pane.newDemo",
  "pane.newDoc",
  "pane.toggleMax",
  "pane.close",
  "pane.focusAlpha",
  "pane.focusBeta",
  "pane.focusGamma",
  "demo.restart",
  "workspace.next",
  "workspace.prev",
  "workspace.activateSlot",
  "floating.closeAll",
  "keymap.showHelp",
]);

function activateSlotArgs(args: Record<string, unknown> | undefined): void {
  const index = args?.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 1 || index > 9) {
    throw new PaneAdeError('workspace.activateSlot requires args: { "index": 1-9 }');
  }
}

const FIXTURE_BINDINGS: Record<string, KeyBindingInput> = {
  "<leader> p": "demo.open",
  "<leader> /": "demo.open",
  "<leader> 1": { command: "workspace.activateSlot", args: { index: 1 } },
  "<leader> 9": { command: "workspace.activateSlot", args: { index: 9 } },
  "<leader> ?": "keymap.showHelp",
  "ctrl+shift+p": "demo.open",
};

const registry: CommandRegistry = {
  commands: [...COMMAND_IDS].map((id) => ({ id, title: id, group: "pane" as const })),
  isCommandId: (id) => COMMAND_IDS.has(id),
  validateArgs: (id, args) => {
    if (id === "workspace.activateSlot") activateSlotArgs(args);
  },
};

function normalizeChord(input: string): string | null {
  try {
    const { keymap } = validateKeymap({ bindings: { [input]: "demo.open" } }, registry, {});
    return Object.keys(keymap.bindings)[0] ?? null;
  } catch {
    return null;
  }
}

function normalizeSequence(input: string, leader: string): string | null {
  try {
    const { keymap } = validateKeymap({ leader, bindings: { [input]: "demo.open" } }, registry, {});
    return Object.keys(keymap.bindings)[0] ?? null;
  } catch {
    return null;
  }
}

describe("normalizeChord", () => {
  test("normalizes aliases, case, and modifier order", () => {
    expect(normalizeChord("Ctrl+Shift+P")).toBe("ctrl+shift+p");
    expect(normalizeChord("shift+ctrl+p")).toBe("ctrl+shift+p");
    expect(normalizeChord("control+option+cmd+k")).toBe("ctrl+alt+meta+k");
    expect(normalizeChord("  Command+Escape  ")).toBe("meta+esc");
  });

  test("normalizes named keys and function keys", () => {
    expect(normalizeChord("space")).toBe("space");
    expect(normalizeChord("pgup")).toBe("pageup");
    expect(normalizeChord("ArrowLeft")).toBe("left");
    expect(normalizeChord("F12")).toBe("f12");
    expect(normalizeChord("return")).toBe("enter");
  });

  test("supports the plus key itself", () => {
    expect(normalizeChord("ctrl++")).toBe("ctrl++");
    expect(normalizeChord("+")).toBe("+");
    expect(normalizeChord("ctrl+plus")).toBe("ctrl++");
  });

  test("returns null for unparseable input", () => {
    expect(normalizeChord("")).toBeNull();
    expect(normalizeChord("   ")).toBeNull();
    expect(normalizeChord("hyper+a")).toBeNull();
    expect(normalizeChord("f13")).toBeNull();
    expect(normalizeChord("ctrl+foo")).toBeNull();
  });
});

describe("normalizeSequence", () => {
  test("expands the leader and joins normalized chords", () => {
    expect(normalizeSequence("<leader> p", "ctrl+space")).toBe("ctrl+space p");
    expect(normalizeSequence("  <leader>   Shift+P ", "ctrl+space")).toBe("ctrl+space shift+p");
    expect(normalizeSequence("Ctrl+Shift+P", "ctrl+space")).toBe("ctrl+shift+p");
    expect(normalizeSequence("<leader>", "ctrl+space")).toBe("ctrl+space");
  });

  test("rejects empty, over-long, misplaced, and invalid sequences", () => {
    expect(normalizeSequence("", "ctrl+space")).toBeNull();
    expect(normalizeSequence("a b c d", "ctrl+space")).toBeNull();
    expect(normalizeSequence("p <leader>", "ctrl+space")).toBeNull();
    expect(normalizeSequence("<leader> hyper+a", "ctrl+space")).toBeNull();
  });
});

describe("validateKeymap", () => {
  test("normalizes the fixture bindings", () => {
    const { keymap, warnings } = validateKeymap(undefined, registry, FIXTURE_BINDINGS);
    expect(keymap.leader).toBe("ctrl+b");
    expect(keymap.timeoutMs).toBe(5000);
    expect(warnings).toEqual([]);
    expect(keymap.bindings["ctrl+b p"]).toEqual({ command: "demo.open" });
    expect(keymap.bindings["ctrl+shift+p"]).toEqual({ command: "demo.open" });
    expect(keymap.bindings["ctrl+b 1"]).toEqual({
      command: "workspace.activateSlot",
      args: { index: 1 },
    });
    expect(keymap.bindings["ctrl+b 9"]).toEqual({
      command: "workspace.activateSlot",
      args: { index: 9 },
    });
  });

  test("drops a binding to an unknown command with a warning", () => {
    const { keymap, warnings } = validateKeymap(
      { bindings: { "<leader> q": "does.not.exist" } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(Object.values(keymap.bindings).some((b) => b.command === "does.not.exist")).toBe(false);
    expect(warnings.join("\n")).toMatch(/unknown command "does.not.exist"/);
  });

  test("keeps the default and the other bindings when a user binding is dropped", () => {
    const { keymap } = validateKeymap(
      { bindings: { "<leader> p": "does.not.exist", "<leader> q": "pane.close" } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(keymap.bindings[`${keymap.leader} p`]).toEqual({ command: "demo.open" });
    expect(keymap.bindings[`${keymap.leader} q`]).toEqual({ command: "pane.close" });
  });

  test("still unbinds a default with null", () => {
    const { keymap } = validateKeymap(
      { bindings: { "<leader> p": null } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(keymap.bindings[`${keymap.leader} p`]).toBeUndefined();
  });

  test("rejects a built-in binding to an unknown command", () => {
    expect(() => validateKeymap({}, registry, { "<leader> q": "does.not.exist" })).toThrow(
      /unknown command "does.not.exist"/,
    );
  });

  test("rejects two spellings of the same user sequence", () => {
    expect(() =>
      validateKeymap(
        { bindings: { "ctrl+x": "pane.close", "Control+x": "pane.close" } },
        registry,
        FIXTURE_BINDINGS,
      ),
    ).toThrow(/defines the same sequence twice/);
  });

  test("null removes a fixture binding", () => {
    const { keymap } = validateKeymap(
      { bindings: { "<leader> p": null } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(keymap.bindings["ctrl+b p"]).toBeUndefined();
    expect(keymap.bindings["ctrl+b /"]).toEqual({ command: "demo.open" });
  });

  test("preserves an optional scope", () => {
    const { keymap } = validateKeymap(
      { bindings: { "ctrl+s": { command: "pane.close", scope: "doc" } } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(keymap.bindings["ctrl+s"]).toEqual({ command: "pane.close", scope: "doc" });
  });

  test("rejects an empty scope", () => {
    expect(() =>
      validateKeymap(
        { bindings: { "ctrl+s": { command: "pane.close", scope: " " } } },
        registry,
        FIXTURE_BINDINGS,
      ),
    ).toThrow(/invalid scope/);
  });

  test("warns about reserved browser/OS shortcuts", () => {
    const { warnings } = validateKeymap(
      { bindings: { "ctrl+w": "pane.close" } },
      registry,
      FIXTURE_BINDINGS,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("ctrl+w");
    expect(warnings[0]).toContain("reserve");
  });

  test("validates command arguments through the registry", () => {
    expect(() =>
      validateKeymap(
        {
          bindings: {
            "<leader> 0": { command: "workspace.activateSlot", args: { index: 0 } },
          },
        },
        registry,
        FIXTURE_BINDINGS,
      ),
    ).toThrow(/index/);
  });

  test("validates the leader, timeout, and unknown keys", () => {
    expect(() => validateKeymap({ leader: "" }, registry, FIXTURE_BINDINGS)).toThrow(
      /keymap\.leader/,
    );
    expect(() => validateKeymap({ leader: "ctrl+a" }, registry, FIXTURE_BINDINGS)).not.toThrow();
    expect(() => validateKeymap({ timeoutMs: 100 }, registry, FIXTURE_BINDINGS)).toThrow(
      /timeoutMs/,
    );
    expect(() => validateKeymap({ timeoutMs: 1500.5 }, registry, FIXTURE_BINDINGS)).toThrow(
      /timeoutMs/,
    );
    expect(() => validateKeymap({ nope: true }, registry, FIXTURE_BINDINGS)).toThrow(
      /keymap has unknown key "nope"/,
    );
    expect(() =>
      validateKeymap({ bindings: { "not a key": "pane.close" } }, registry, FIXTURE_BINDINGS),
    ).toThrow(/invalid sequence/);
  });
});
