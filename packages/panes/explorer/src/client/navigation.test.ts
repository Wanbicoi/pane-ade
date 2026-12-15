/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { ExplorerEntry, ExplorerEntryKind } from "../shared/index.ts";
import { navigationIntent } from "./navigation.ts";
import type { ExplorerRow } from "./rows.ts";

function entry(relative: string, depth: number, kind: ExplorerEntryKind = "file"): ExplorerRow {
  const explorerEntry: ExplorerEntry = {
    name: relative.split("/").pop() ?? relative,
    path: `/w/${relative}`,
    relative,
    kind,
  };
  return { kind: "entry", entry: explorerEntry, depth };
}

const rows: ExplorerRow[] = [
  entry("src", 0, "dir"),
  entry("src/a.ts", 1),
  entry("README.md", 0),
  { kind: "loading", relative: "docs", depth: 0 },
];

const expandedSrc = (relative: string): boolean => relative === "src";
const nothingExpanded = (): boolean => false;

function navigate(key: string, active: string | null, isExpanded = expandedSrc) {
  return navigationIntent({ rows, active, key, isExpanded });
}

describe("navigationIntent", () => {
  test("moves down from no focus to the first entry and wraps at the end", () => {
    expect(navigate("ArrowDown", null)).toEqual({ type: "focus", relative: "src" });
    expect(navigate("ArrowDown", "README.md")).toEqual({ type: "focus", relative: "src" });
  });

  test("moves up to the previous entry, staying on the first", () => {
    expect(navigate("ArrowUp", null)).toEqual({ type: "focus", relative: "README.md" });
    expect(navigate("ArrowUp", "README.md")).toEqual({ type: "focus", relative: "src/a.ts" });
    expect(navigate("ArrowUp", "src")).toEqual({ type: "focus", relative: "src" });
  });

  test("right expands a collapsed directory, then descends into an expanded one", () => {
    expect(navigate("ArrowRight", "src", nothingExpanded)).toEqual({
      type: "toggle",
      relative: "src",
    });
    expect(navigate("ArrowRight", "src")).toEqual({ type: "focus", relative: "src/a.ts" });
    expect(navigate("ArrowRight", "src/a.ts")).toEqual({ type: "none" });
  });

  test("left collapses an expanded directory, then climbs to the parent", () => {
    expect(navigate("ArrowLeft", "src")).toEqual({ type: "toggle", relative: "src" });
    expect(navigate("ArrowLeft", "src/a.ts", nothingExpanded)).toEqual({
      type: "focus",
      relative: "src",
    });
    expect(navigate("ArrowLeft", "README.md", nothingExpanded)).toEqual({ type: "none" });
  });

  test("home and end jump to the ends of the visible entries", () => {
    expect(navigate("Home", "README.md")).toEqual({ type: "focus", relative: "src" });
    expect(navigate("End", "src")).toEqual({ type: "focus", relative: "README.md" });
  });

  test("enter and space activate the focused entry", () => {
    expect(navigate("Enter", "src/a.ts")).toEqual({ type: "activate", relative: "src/a.ts" });
    expect(navigate(" ", "README.md")).toEqual({ type: "activate", relative: "README.md" });
    expect(navigate("Enter", null)).toEqual({ type: "none" });
  });

  test("ignores keys it does not own and a tree with no entries", () => {
    expect(navigate("Tab", "src")).toBeNull();
    expect(
      navigationIntent({ rows: [], active: null, key: "ArrowDown", isExpanded: nothingExpanded }),
    ).toBeNull();
  });
});
