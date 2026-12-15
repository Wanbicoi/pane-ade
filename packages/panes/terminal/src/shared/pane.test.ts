import { describe, expect, test } from "bun:test";
import { parsePaneConfig } from "@pane-ade/sdk";
import { terminalPaneDefinition } from "./pane.ts";

describe("parsePaneConfig for a terminal pane", () => {
  test("reads the stored cwd, argv, title and meta", () => {
    expect(
      parsePaneConfig(terminalPaneDefinition, {
        cwd: "/repo",
        argv: ["bun", "run", "dev"],
        title: "dev server",
        meta: { task: { source: "bun", name: "dev" } },
      }),
    ).toEqual({
      cwd: "/repo",
      argv: ["bun", "run", "dev"],
      title: "dev server",
      meta: { task: { source: "bun", name: "dev" } },
    });
  });

  test("falls back to the empty default when the stored config is invalid", () => {
    expect(parsePaneConfig(terminalPaneDefinition, { cwd: 3 })).toEqual({});
    expect(parsePaneConfig(terminalPaneDefinition, { argv: "bun run dev" })).toEqual({});
    expect(parsePaneConfig(terminalPaneDefinition, null)).toEqual({});
  });
});
