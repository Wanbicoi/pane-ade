import { describe, expect, test } from "bun:test";
import type { Host } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import type { TerminalStartOptions } from "../shared/contract/index.ts";
import { paneEnvironment, pickShell, resolveCommand } from "./session-starter.ts";

function options(overrides: Partial<TerminalStartOptions> = {}): TerminalStartOptions {
  return { cwd: "/tmp", ...overrides };
}

describe("session command resolution", () => {
  test("uses argv when given and keeps the shell only as a fallback", () => {
    expect(resolveCommand(options({ argv: ["/bin/sh", "-c", "true"] }), "/bin/bash")).toEqual({
      file: "/bin/sh",
      args: ["-c", "true"],
      argv: ["/bin/sh", "-c", "true"],
    });
  });

  test("falls back to the resolved shell", () => {
    expect(resolveCommand(options(), "/bin/zsh")).toEqual({
      file: "/bin/zsh",
      args: [],
      argv: null,
    });
  });
});

describe("what pane-ade adds to the environment", () => {
  test("forces truecolor, marks the pane and applies overrides, and adds nothing else", () => {
    expect(paneEnvironment("p1", { PANE_ADE_TEST: "override" })).toEqual({
      COLORTERM: "truecolor",
      PANE_ADE: "1",
      PANE_ADE_PANE_ID: "p1",
      PANE_ADE_TEST: "override",
    });
  });

  test("with no overrides it is only truecolor and the markers", () => {
    expect(paneEnvironment("p2")).toEqual({
      COLORTERM: "truecolor",
      PANE_ADE: "1",
      PANE_ADE_PANE_ID: "p2",
    });
  });
});

describe("shell picking", () => {
  const on = (id: string, shell: string): Host => ({ ...createLocalHost(), id, shell });

  test("the config picks the shell on this machine", () => {
    expect(pickShell(on("local", "/bin/zsh"), "/bin/fish")).toBe("/bin/fish");
  });

  test("this machine's host names the shell when the config does not", () => {
    expect(pickShell(on("local", "/bin/zsh"), null)).toBe("/bin/zsh");
  });

  test("another host runs its user's shell: the config is a path on this machine", () => {
    expect(pickShell(on("far", "/bin/bash"), "/bin/fish")).toBe("/bin/bash");
  });
});
