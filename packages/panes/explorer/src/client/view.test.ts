import { describe, expect, test } from "bun:test";
import { parseExplorerView } from "./view.ts";

describe("parseExplorerView", () => {
  test("reads the open folders and the focused row", () => {
    expect(parseExplorerView({ expanded: ["", "src"], focus: "src/a.ts" })).toEqual({
      expanded: ["", "src"],
      focus: "src/a.ts",
    });
  });

  test("shows the root only when nothing readable was stored", () => {
    for (const raw of [undefined, null, 4, "x", [], { expanded: "src", focus: 3 }]) {
      expect(parseExplorerView(raw)).toEqual({ expanded: [""], focus: null });
    }
  });

  test("keeps the root open and drops entries that are not paths", () => {
    expect(parseExplorerView({ expanded: ["src", 4, null, "docs"] })).toEqual({
      expanded: ["", "src", "docs"],
      focus: null,
    });
  });
});
