import { describe, expect, test } from "bun:test";
import { newTerminalConfig } from "./newTerminalConfig.ts";

describe("newTerminalConfig", () => {
  test("starts in the workspace folder with no args", () => {
    expect(newTerminalConfig(undefined, "/ws")).toEqual({ cwd: "/ws" });
  });

  test("has no cwd with empty args and no workspace", () => {
    expect(newTerminalConfig({}, undefined)).toEqual({ cwd: undefined });
  });

  test("carries argv and title", () => {
    expect(
      newTerminalConfig({ argv: ["sudo", "-u", "troy", "--", "claude"], title: "troy" }, "/ws"),
    ).toEqual({ cwd: "/ws", argv: ["sudo", "-u", "troy", "--", "claude"], title: "troy" });
  });

  test("lets cwd override the workspace", () => {
    expect(newTerminalConfig({ cwd: "/other" }, "/ws")).toEqual({ cwd: "/other" });
  });

  test("ignores keys it does not read", () => {
    expect(newTerminalConfig({ argv: ["claude"], meta: { x: 1 }, index: 3 }, "/ws")).toEqual({
      cwd: "/ws",
      argv: ["claude"],
    });
  });

  test("refuses an argv that is not a list of strings", () => {
    expect(() => newTerminalConfig({ argv: "claude" }, "/ws")).toThrow("pane.newTerminal args");
  });
});
