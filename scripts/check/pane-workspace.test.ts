import { describe, expect, test } from "bun:test";
import { activeWorkspaceReads } from "./pane-workspace.ts";

const lines = (text: string): number[] => activeWorkspaceReads(text).map((read) => read.line);

describe("pane workspace reads", () => {
  test("flags a read of the active workspace", () => {
    expect(lines("const id = clientState().activeWorkspaceId;")).toEqual([1]);
    expect(lines("const { activeWorkspaceId } = state;")).toEqual([1]);
  });

  test("reports the line of each read", () => {
    expect(
      lines("const a = 1;\nconst id = s.activeWorkspaceId;\nconst b = s.activeWorkspaceId;"),
    ).toEqual([2, 3]);
  });

  test("allows the shell's workspace", () => {
    expect(lines("const id = shellWorkspaceId(clientState());")).toEqual([]);
  });

  test("ignores a comment", () => {
    expect(lines("// the activeWorkspaceId is the server's\nconst a = 1;")).toEqual([]);
  });
});
