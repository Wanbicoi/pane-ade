/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type {
  ExplorerChange,
  ExplorerEntry,
  ExplorerEntryKind,
  ExplorerListing,
} from "../shared/index.ts";
import { buildChangeRows, buildRows, isEntryRow } from "./rows.ts";
import type { ExplorerChanges, ExplorerPaneState } from "./state.ts";

function changed(changes: ExplorerChange[]): ExplorerChanges {
  return { kind: "ready", changes, repo: true, truncated: false };
}

function entry(name: string, kind: ExplorerEntryKind, relative = name): ExplorerEntry {
  return { name, path: `/w/${relative}`, relative, kind };
}

function listing(relative: string, entries: ExplorerEntry[], truncated = false): ExplorerListing {
  return { dir: `/w/${relative}`, relative, entries, truncated };
}

function pane(partial: Partial<ExplorerPaneState> = {}): ExplorerPaneState {
  return {
    workspaceId: "w",
    root: "/w",
    showHidden: false,
    followEditor: false,
    listings: {},
    loading: {},
    errors: {},
    range: null,
    changesOnly: false,
    changes: { kind: "idle" },
    sync: { kind: "idle" },
    changeCollapsed: [],
    ...partial,
  };
}

function paths(rows: ReturnType<typeof buildRows>): string[] {
  return rows.filter(isEntryRow).map((row) => row.entry.relative);
}

describe("buildRows", () => {
  test("lists only expanded directories", () => {
    const state = pane({
      listings: {
        "": listing("", [entry("src", "dir"), entry("a.ts", "file")]),
        src: listing("src", [entry("b.ts", "file", "src/b.ts")]),
      },
    });
    expect(paths(buildRows(state, [""]))).toEqual(["src", "a.ts"]);
  });

  test("interleaves expanded children with their depth", () => {
    const state = pane({
      listings: {
        "": listing("", [entry("src", "dir"), entry("z.ts", "file")]),
        src: listing("src", [
          entry("nested", "dir", "src/nested"),
          entry("b.ts", "file", "src/b.ts"),
        ]),
        "src/nested": listing("src/nested", [entry("c.ts", "file", "src/nested/c.ts")]),
      },
    });
    const rows = buildRows(state, ["", "src", "src/nested"]);
    expect(paths(rows)).toEqual(["src", "src/nested", "src/nested/c.ts", "src/b.ts", "z.ts"]);
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 2, 1, 0]);
  });

  test("renders loading, error, and truncation notes in place", () => {
    const state = pane({
      listings: {
        "": listing("", [entry("busy", "dir"), entry("broken", "dir"), entry("big", "dir")]),
        big: listing("big", [entry("x", "file", "big/x")], true),
      },
      loading: { busy: true },
      errors: { broken: "permission denied" },
    });
    const rows = buildRows(state, ["", "busy", "broken", "big"]);
    expect(rows.map((row) => row.kind)).toEqual([
      "entry",
      "loading",
      "entry",
      "error",
      "entry",
      "entry",
      "truncated",
    ]);
  });

  test("descends into a directory symlink like a folder", () => {
    const state = pane({
      listings: {
        "": listing("", [entry("link-dir", "symlink-dir")]),
        "link-dir": listing("link-dir", [entry("link-dir/inside.txt", "file")]),
      },
    });
    expect(paths(buildRows(state, ["", "link-dir"]))).toEqual(["link-dir", "link-dir/inside.txt"]);
  });
});

const HIDDEN = [".*"];

describe("buildChangeRows", () => {
  test("builds only the changed files and the folders that contain them", () => {
    const state = pane({
      changesOnly: true,
      changes: changed([
        { path: "src/b.ts", status: "modified" },
        { path: "src/nested/c.ts", status: "untracked" },
        { path: "a.ts", status: "added" },
      ]),
    });
    const rows = buildChangeRows(state, HIDDEN);
    expect(paths(rows)).toEqual(["src", "src/nested", "src/nested/c.ts", "src/b.ts", "a.ts"]);
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 2, 1, 0]);
  });

  test("honors collapsed change folders", () => {
    const state = pane({
      changesOnly: true,
      changes: changed([
        { path: "src/b.ts", status: "modified" },
        { path: "src/nested/c.ts", status: "untracked" },
      ]),
      changeCollapsed: ["src"],
    });
    expect(paths(buildChangeRows(state, HIDDEN))).toEqual(["src"]);
  });

  test("builds absolute paths from the workspace root", () => {
    const state = pane({
      changesOnly: true,
      changes: changed([{ path: "src/b.ts", status: "modified" }]),
    });
    const row = buildChangeRows(state, HIDDEN).find((candidate) => candidate.kind === "entry");
    expect(row && isEntryRow(row) ? row.entry.path : null).toBe("/w/src");
  });

  test("builds absolute paths from a root on a drive or with a trailing slash", () => {
    const changes = changed([{ path: "src/b.ts", status: "modified" }]);
    for (const [root, expected] of [
      ["C:/Work", "C:/Work/src"],
      ["C:\\Work", "C:/Work/src"],
      ["/w/", "/w/src"],
    ] as const) {
      const rows = buildChangeRows(pane({ root, changesOnly: true, changes }), HIDDEN);
      const row = rows.find((candidate) => candidate.kind === "entry");
      expect(row && isEntryRow(row) ? row.entry.path : null).toBe(expected);
    }
  });

  test("hides dot paths unless hidden files are shown", () => {
    const changes = [
      { path: ".config/settings.json", status: "modified" as const },
      { path: "src/a.ts", status: "modified" as const },
    ];
    expect(
      paths(buildChangeRows(pane({ changesOnly: true, changes: changed(changes) }), HIDDEN)),
    ).toEqual(["src", "src/a.ts"]);
    expect(
      paths(
        buildChangeRows(
          pane({ changesOnly: true, changes: changed(changes), showHidden: true }),
          HIDDEN,
        ),
      ),
    ).toEqual([".config", ".config/settings.json", "src", "src/a.ts"]);
  });

  test("takes what counts as hidden from the hidden patterns", () => {
    const changes = [
      { path: ".github/ci.yml", status: "modified" as const },
      { path: ".env", status: "modified" as const },
    ];
    const state = pane({ changesOnly: true, changes: changed(changes) });
    expect(paths(buildChangeRows(state, [".*", "!.github"]))).toEqual([
      ".github",
      ".github/ci.yml",
    ]);
    expect(paths(buildChangeRows(state, []))).toEqual([".github", ".github/ci.yml", ".env"]);
  });
});
