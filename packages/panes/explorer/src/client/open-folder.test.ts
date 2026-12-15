import { beforeEach, describe, expect, mock, test } from "bun:test";

const opened: unknown[] = [];
const focused: string[] = [];
const reported: unknown[] = [];
let panes: { id: string; type: string; surfaceId: string; config: unknown }[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  shellWorkspaceId: (state: { activeWorkspaceId: string | null }) => state.activeWorkspaceId,
  clientState: () => ({
    activeWorkspaceId: "w1",
    workspaces: [{ id: "w1", path: "/srv/app" }],
    surfaces: { w1: { id: "w1", kind: "workspace", root: null } },
    panes,
  }),
  reportError: (error: unknown) => reported.push(error),
  workbench: {
    open: async (request: unknown) => {
      opened.push(request);
      return { ok: true, paneId: "p_new" };
    },
    focusPane: (paneId: string) => focused.push(paneId),
  },
}));

const { openExplorerFolder, resolveFolder } = await import("./open-folder.ts");

beforeEach(() => {
  opened.length = 0;
  focused.length = 0;
  reported.length = 0;
  panes = [];
});

describe("resolveFolder", () => {
  test("resolves a relative folder from the workspace folder", () => {
    expect(resolveFolder("/srv/app", "packages/panes/")).toBe("/srv/app/packages/panes");
  });

  test("resolves from the folder of the source file", () => {
    expect(resolveFolder("/srv/app", "../ui/", "/srv/app/src/a.ts")).toBe("/srv/app/ui");
  });

  test("takes an absolute folder as is", () => {
    expect(resolveFolder("/srv/app", "/etc/nixos/")).toBe("/etc/nixos");
  });

  test("keeps a folder above the top at the top", () => {
    expect(resolveFolder("/srv/app", "../../../../")).toBe("/");
  });
});

describe("resolveFolder on a drive", () => {
  test("resolves from a source file there, and takes another drive as is", () => {
    expect(resolveFolder("C:/Work/app", "../ui", "C:/Work/app/src/a.ts")).toBe("C:/Work/app/ui");
    expect(resolveFolder("C:/Work/app", "D:\\data\\x")).toBe("D:/data/x");
  });
});

describe("explorer.open with a cwd", () => {
  test("opens a new explorer rooted at a folder inside the workspace", async () => {
    await openExplorerFolder({ cwd: "docs/", sourcePaneId: "p_term", placement: "tab" });

    expect(opened).toEqual([
      {
        target: { kind: "pane", type: "explorer", config: { root: "/srv/app/docs" } },
        duplicate: true,
        from: { paneId: "p_term", path: undefined, workspaceId: undefined },
        placement: "tab",
      },
    ]);
  });

  test("opens a new explorer rooted at a folder outside the workspace", async () => {
    await openExplorerFolder({ cwd: "/etc/nixos/" });

    expect(opened).toMatchObject([
      { target: { config: { root: "/etc/nixos" } }, duplicate: true, placement: "tab" },
    ]);
    expect(reported).toEqual([]);
  });

  test("brings forward the explorer already rooted at that folder", async () => {
    panes = [{ id: "p_old", type: "explorer", surfaceId: "w1", config: { root: "/etc/nixos" } }];

    await openExplorerFolder({ cwd: "/etc/nixos/" });

    expect(focused).toEqual(["p_old"]);
    expect(opened).toEqual([]);
  });

  test("a workspace's own explorer is not taken for a rooted one", async () => {
    panes = [{ id: "p_tree", type: "explorer", surfaceId: "w1", config: {} }];

    await openExplorerFolder({ cwd: "docs/" });

    expect(focused).toEqual([]);
    expect(opened).toHaveLength(1);
  });

  test("reveal opens the workspace's own tree and not a rooted pane", async () => {
    await openExplorerFolder({ cwd: "docs/", reveal: true });

    expect(opened).toEqual([
      { target: { kind: "pane", type: "explorer" }, from: { workspaceId: "w1" } },
    ]);
  });

  test("reveal still roots a pane for a folder outside the workspace", async () => {
    await openExplorerFolder({ cwd: "/etc/nixos/", reveal: true });

    expect(opened).toMatchObject([{ target: { config: { root: "/etc/nixos" } } }]);
  });

  test("a home folder is refused with a warning", async () => {
    await openExplorerFolder({ cwd: "~/code/" });

    expect(opened).toEqual([]);
    expect(reported).toHaveLength(1);
  });

  test("with no cwd it only shows the workspace tree", async () => {
    await openExplorerFolder(undefined);

    expect(opened).toEqual([{ target: { kind: "pane", type: "explorer" } }]);
  });
});
