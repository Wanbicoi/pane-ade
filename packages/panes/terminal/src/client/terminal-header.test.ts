import { describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/sdk";
import { terminalHeader } from "./terminal-header.ts";

function pane(config: unknown): Pane {
  return {
    id: "t1",
    surfaceId: "w1",
    type: "terminal",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("a terminal's header title", () => {
  test("the title the shell sets names an unnamed terminal", () => {
    expect(terminalHeader(pane({}), "vim notes.md")).toEqual({ title: "vim notes.md" });
  });

  test("a configured title wins over the title the shell sets", () => {
    expect(terminalHeader(pane({ title: "build" }), "vim notes.md")).toBeUndefined();
  });

  test("an empty configured title is no title, so the shell's title names the terminal", () => {
    expect(terminalHeader(pane({ title: "" }), "vim notes.md")).toEqual({ title: "vim notes.md" });
  });

  test("no shell title leaves the default name", () => {
    expect(terminalHeader(pane({}), undefined)).toBeUndefined();
    expect(terminalHeader(pane({}), "")).toBeUndefined();
  });
});
