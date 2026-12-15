import { describe, expect, test } from "bun:test";
import type { CommandRegistry } from "./commands.ts";
import { PaneAdeError } from "./errors.ts";
import {
  resolveUserCommands,
  type UserCommand,
  userCommandsConfigSchema,
} from "./user-command-config.ts";

const IDS = new Set(["pane.newTerminal", "web.openExternal"]);
const registry: CommandRegistry = {
  commands: [],
  isCommandId: (id) => IDS.has(id),
  validateArgs: (id, args) => {
    if (id === "web.openExternal" && typeof args?.url !== "string") {
      throw new PaneAdeError("web.openExternal needs a url");
    }
  },
};

function command(overrides: Partial<UserCommand>): UserCommand {
  return {
    id: "user.claude",
    title: "Claude",
    command: "pane.newTerminal",
    args: {},
    keywords: [],
    ...overrides,
  };
}

describe("userCommandsConfigSchema", () => {
  test("fills args and keywords", () => {
    const parsed = userCommandsConfigSchema.parse([
      { id: "user.claude", title: "Claude", command: "pane.newTerminal" },
    ]);
    expect(parsed).toEqual([command({})]);
  });

  test("requires the user. prefix", () => {
    const result = userCommandsConfigSchema.safeParse([
      { id: "claude", title: "Claude", command: "pane.newTerminal" },
    ]);
    expect(result.success).toBe(false);
  });

  test("rejects an unknown key", () => {
    const result = userCommandsConfigSchema.safeParse([
      { id: "user.a", title: "A", command: "pane.newTerminal", icon: "x" },
    ]);
    expect(result.success).toBe(false);
  });
});

describe("resolveUserCommands", () => {
  test("keeps a command that can run", () => {
    const { commands, warnings } = resolveUserCommands([command({})], registry);
    expect(commands).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  test("skips an id a registered command already uses", () => {
    const taken = { ...registry, isCommandId: (id: string) => id === "user.claude" || IDS.has(id) };
    const { commands, warnings } = resolveUserCommands([command({})], taken);
    expect(commands).toEqual([]);
    expect(warnings[0]).toContain("already used");
  });

  test("skips a repeated user id but keeps the first", () => {
    const { commands, warnings } = resolveUserCommands(
      [command({ title: "first" }), command({ title: "second" })],
      registry,
    );
    expect(commands.map((entry) => entry.title)).toEqual(["first"]);
    expect(warnings).toHaveLength(1);
  });

  test("skips a target nobody registered", () => {
    const { commands, warnings } = resolveUserCommands(
      [command({ command: "nope.nothing" })],
      registry,
    );
    expect(commands).toEqual([]);
    expect(warnings[0]).toContain("not a registered command");
  });

  test("skips args the target rejects, and keeps the next command", () => {
    const { commands, warnings } = resolveUserCommands(
      [
        command({ id: "user.docs", command: "web.openExternal" }),
        command({ id: "user.docs2", command: "web.openExternal", args: { url: "https://a.b" } }),
      ],
      registry,
    );
    expect(commands.map((entry) => entry.id)).toEqual(["user.docs2"]);
    expect(warnings[0]).toContain("needs a url");
  });
});
