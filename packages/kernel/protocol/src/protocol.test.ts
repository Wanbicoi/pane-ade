import { describe, expect, test } from "bun:test";
import {
  dockSetCollapsedParams,
  floatRaiseParams,
  floatSetGeometryParams,
  paneMoveParams,
  paneMoveToFloatParams,
  paneRenameParams,
  paneRenameTabParams,
  paneSplitParams,
  paneUpdateParams,
} from "./procedures.ts";

describe("pane.split params", () => {
  test("accepts a direction with defaults", () => {
    expect(paneSplitParams.parse({ paneId: "p_1", dir: "vertical" })).toEqual({
      paneId: "p_1",
      dir: "vertical",
    });
  });

  test("accepts a type, title, and config override", () => {
    expect(
      paneSplitParams.parse({
        paneId: "p_1",
        dir: "horizontal",
        type: "editor",
        title: "README",
        config: { path: "README.md" },
      }),
    ).toMatchObject({ dir: "horizontal", type: "editor" });
  });

  test("rejects an unknown direction", () => {
    expect(paneSplitParams.safeParse({ paneId: "p_1", dir: "diagonal" }).success).toBe(false);
  });
});

describe("pane.rename params", () => {
  test("names a pane, and a null name gives it back to its live or type title", () => {
    expect(paneRenameParams.parse({ paneId: "p_1", title: "Notes" }).title).toBe("Notes");
    expect(paneRenameParams.parse({ paneId: "p_1", title: null }).title).toBeNull();
    expect(paneRenameParams.safeParse({ paneId: "p_1", title: "" }).success).toBe(false);
  });
});

describe("pane.renameTab params", () => {
  test("names a tab, and a null name gives it back to its pane", () => {
    expect(paneRenameTabParams.parse({ paneId: "p_1", title: "README" }).title).toBe("README");
    expect(paneRenameTabParams.parse({ paneId: "p_1", title: null }).title).toBeNull();
  });

  test("refuses an empty name", () => {
    expect(paneRenameTabParams.safeParse({ paneId: "p_1", title: "" }).success).toBe(false);
  });
});

describe("pane.update params", () => {
  test("carries no title: a pane has no name of its own", () => {
    expect(paneUpdateParams.parse({ paneId: "p_1", title: "README" })).toEqual({ paneId: "p_1" });
  });
});

describe("dock.setCollapsed params", () => {
  test("takes an explicit boolean and rejects a missing flag", () => {
    expect(dockSetCollapsedParams.parse({ side: "left", collapsed: false })).toEqual({
      side: "left",
      collapsed: false,
    });
    expect(dockSetCollapsedParams.safeParse({ side: "left" }).success).toBe(false);
  });
});

describe("pane.move params", () => {
  test("accepts every drop zone", () => {
    for (const zone of ["left", "right", "top", "bottom", "center"]) {
      expect(paneMoveParams.safeParse({ paneId: "p_1", targetId: "p_2", zone }).success).toBe(true);
    }
  });

  test("rejects an unknown zone or a missing target", () => {
    expect(paneMoveParams.safeParse({ paneId: "p_1", targetId: "p_2", zone: "x" }).success).toBe(
      false,
    );
    expect(paneMoveParams.safeParse({ paneId: "p_1", zone: "left" }).success).toBe(false);
  });
});

describe("float params", () => {
  test("setGeometry takes a surface and four numbers, left for the server to clamp", () => {
    expect(
      floatSetGeometryParams.parse({ surfaceId: "f_1", dx: -5, dy: 9999999, width: 1, height: 1 }),
    ).toEqual({ surfaceId: "f_1", dx: -5, dy: 9999999, width: 1, height: 1 });
    expect(floatSetGeometryParams.safeParse({ surfaceId: "f_1", dx: 0 }).success).toBe(false);
  });

  test("raise names a surface; moveToFloat names a pane and optionally its layout tab", () => {
    expect(floatRaiseParams.parse({ surfaceId: "f_1" })).toEqual({ surfaceId: "f_1" });
    expect(paneMoveToFloatParams.parse({ paneId: "p_1", layoutTabId: "t_1" })).toEqual({
      paneId: "p_1",
      layoutTabId: "t_1",
    });
    expect(paneMoveToFloatParams.safeParse({}).success).toBe(false);
  });
});
