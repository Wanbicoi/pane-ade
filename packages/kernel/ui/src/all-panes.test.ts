import { describe, expect, test } from "bun:test";
import { collectAllPanes } from "./all-panes.ts";
import type { Pane, Workspace } from "./types.ts";

function pane(id: string, surfaceId: string): Pane {
  return {
    id,
    surfaceId,
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

const workspace = (id: string): Workspace => ({
  id,
  name: id,
  host: "local",
  icon: "folder-open",
  path: `/${id}`,
  createdAt: 0,
  updatedAt: 0,
});

describe("collectAllPanes", () => {
  const workspaces = [workspace("a"), workspace("b")];
  const byWorkspace = { a: [pane("a1", "a")], b: [pane("b1", "b")] };

  test("lists the active workspace first, then the others", () => {
    expect(collectAllPanes(workspaces, "b", byWorkspace, []).map((p) => p.id)).toEqual([
      "b1",
      "a1",
    ]);
  });

  test("dock panes follow the active workspace's panes, ahead of the other workspaces", () => {
    const dock = [pane("d1", "a")];
    expect(collectAllPanes(workspaces, "a", byWorkspace, dock).map((p) => p.id)).toEqual([
      "a1",
      "d1",
      "b1",
    ]);
  });

  test("with no active workspace the dock panes still come first", () => {
    const dock = [pane("d1", "dock")];
    expect(collectAllPanes(workspaces, null, byWorkspace, dock).map((p) => p.id)).toEqual([
      "d1",
      "a1",
      "b1",
    ]);
  });

  test("workspaces whose panes are not known yet contribute nothing", () => {
    expect(collectAllPanes(workspaces, "a", { a: [pane("a1", "a")] }, []).map((p) => p.id)).toEqual(
      ["a1"],
    );
  });
});
