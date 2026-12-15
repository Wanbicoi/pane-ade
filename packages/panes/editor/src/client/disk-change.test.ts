import { describe, expect, test } from "bun:test";
import { decideDiskChange } from "./disk-change.ts";

describe("decideDiskChange", () => {
  test("the same text is ignored, dirty or not (our own save)", () => {
    expect(decideDiskChange({ disk: "a", current: "a", dirty: false })).toBe("ignore");
    expect(decideDiskChange({ disk: "a", current: "a", dirty: true })).toBe("ignore");
  });

  test("a clean pane takes the disk text", () => {
    expect(decideDiskChange({ disk: "b", current: "a", dirty: false })).toBe("reload");
  });

  test("a dirty pane keeps its edits and reports a conflict", () => {
    expect(decideDiskChange({ disk: "b", current: "a", dirty: true })).toBe("conflict");
  });
});
