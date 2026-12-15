/// <reference types="bun" />
import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { ExplorerEntry } from "../shared/index.ts";

const opened: unknown[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  workbench: {
    open: (request: unknown) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    },
  },
}));

const { openExplorerEntry } = await import("./open-entry.ts");

function entry(kind: ExplorerEntry["kind"], name = "file.ts"): ExplorerEntry {
  return { name, path: `/w/${name}`, relative: name, kind };
}

beforeEach(() => {
  opened.length = 0;
});

describe("openExplorerEntry", () => {
  test("opens the file as an outer tab without stealing focus", () => {
    openExplorerEntry(entry("file"));
    expect(opened).toEqual([
      { target: { kind: "file", path: "/w/file.ts" }, placement: "tab", focus: false },
    ]);
  });

  test("opens symlinked files the same way", () => {
    openExplorerEntry(entry("symlink-file", "link.ts"));
    expect(opened).toEqual([
      { target: { kind: "file", path: "/w/link.ts" }, placement: "tab", focus: false },
    ]);
  });

  test("ignores directories, directory symlinks and broken links", () => {
    openExplorerEntry(entry("dir", "src"));
    openExplorerEntry(entry("symlink-dir", "linked"));
    openExplorerEntry(entry("symlink-broken", "gone"));
    expect(opened).toHaveLength(0);
  });

  test("asks for the diff view when given a diff target", () => {
    const diff = { workspaceId: "w", path: "file.ts" };
    openExplorerEntry(entry("file"), { diff });
    expect(opened).toEqual([
      {
        target: { kind: "file", path: "/w/file.ts" },
        placement: "tab",
        focus: false,
        view: { id: "diff", data: diff },
      },
    ]);
  });
});
