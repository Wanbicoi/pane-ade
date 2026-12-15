import { describe, expect, test } from "bun:test";
import { panePanelId, paneTabId, tabIndexForKey } from "./tab-nav.ts";

describe("tabIndexForKey", () => {
  test("horizontal arrows walk the strip and wrap at both ends", () => {
    expect(tabIndexForKey("ArrowRight", 0, 3, "horizontal")).toBe(1);
    expect(tabIndexForKey("ArrowRight", 2, 3, "horizontal")).toBe(0);
    expect(tabIndexForKey("ArrowLeft", 0, 3, "horizontal")).toBe(2);
    expect(tabIndexForKey("ArrowLeft", 1, 3, "horizontal")).toBe(0);
  });

  test("a vertical strip uses the vertical arrows", () => {
    expect(tabIndexForKey("ArrowDown", 0, 3, "vertical")).toBe(1);
    expect(tabIndexForKey("ArrowUp", 2, 3, "vertical")).toBe(1);
    expect(tabIndexForKey("ArrowRight", 0, 3, "vertical")).toBeNull();
    expect(tabIndexForKey("ArrowDown", 0, 3, "horizontal")).toBeNull();
  });

  test("Home and End go to the ends", () => {
    expect(tabIndexForKey("Home", 2, 3, "horizontal")).toBe(0);
    expect(tabIndexForKey("End", 0, 3, "vertical")).toBe(2);
  });

  test("other keys and an empty strip do nothing", () => {
    expect(tabIndexForKey("Enter", 0, 3, "horizontal")).toBeNull();
    expect(tabIndexForKey("ArrowRight", 0, 0, "horizontal")).toBeNull();
  });
});

describe("pane tab and panel ids", () => {
  test("are derived from the pane id and do not collide", () => {
    expect(paneTabId("p1")).toBe("pane-tab-p1");
    expect(panePanelId("p1")).toBe("pane-panel-p1");
    expect(paneTabId("p1")).not.toBe(panePanelId("p1"));
  });
});
