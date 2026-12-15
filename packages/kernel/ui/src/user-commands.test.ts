import { describe, expect, mock, test } from "bun:test";
import type { CommandMeta } from "@pane-ade/core";
import type { CommandHandler } from "@pane-ade/sdk/client";

const runCommand = mock((_id: string, _args?: Record<string, unknown>) => {});
mock.module("./workbench.ts", () => ({ runCommand }));

const { syncUserCommands } = await import("./user-commands.ts");

const claude = {
  id: "user.claude",
  title: "New Claude terminal",
  command: "pane.newTerminal",
  args: { argv: ["claude"] },
  keywords: ["ai"],
};

function setup() {
  const commands: Record<string, CommandHandler> = { "pane.newTerminal": () => {} };
  const meta: CommandMeta[] = [{ id: "pane.newTerminal", title: "New terminal", group: "pane" }];
  return { commands, meta };
}

describe("syncUserCommands", () => {
  test("registers metadata search can list and a handler that runs the target", () => {
    const { commands, meta } = setup();
    const added = syncUserCommands(commands, meta, [], [claude]);
    expect(added).toEqual(["user.claude"]);
    expect(meta.find((entry) => entry.id === "user.claude")).toEqual({
      id: "user.claude",
      title: "New Claude terminal",
      group: "user",
      keywords: ["ai"],
    });
    commands["user.claude"]?.(undefined);
    expect(runCommand).toHaveBeenCalledWith("pane.newTerminal", { argv: ["claude"] });
  });

  test("an edited config replaces the commands the last sync added", () => {
    const { commands, meta } = setup();
    const first = syncUserCommands(commands, meta, [], [claude]);
    const second = syncUserCommands(commands, meta, first, [{ ...claude, id: "user.other" }]);
    expect(second).toEqual(["user.other"]);
    expect("user.claude" in commands).toBe(false);
    expect(meta.map((entry) => entry.id)).toEqual(["pane.newTerminal", "user.other"]);
  });

  test("a section that does not parse registers nothing", () => {
    const { commands, meta } = setup();
    expect(syncUserCommands(commands, meta, [], "garbage")).toEqual([]);
    expect(meta).toHaveLength(1);
  });

  test("never overrides a command a pane declared", () => {
    const { commands, meta } = setup();
    const clash = { ...claude, id: "user.pane" };
    meta.push({ id: "user.pane", title: "pane's", group: "pane" });
    expect(syncUserCommands(commands, meta, [], [clash])).toEqual([]);
  });
});
