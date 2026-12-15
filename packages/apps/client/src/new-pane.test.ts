import { describe, expect, test } from "bun:test";
import { newPaneRequest } from "./new-pane.ts";

describe("newPaneRequest", () => {
  test("asks for a pane of the type, duplicated, with the default placement left out", () => {
    expect(newPaneRequest({ type: "terminal" })).toEqual({
      target: { kind: "pane", type: "terminal" },
      duplicate: true,
    });
  });

  test("passes the config and the placement through", () => {
    expect(
      newPaneRequest({ type: "terminal", config: { argv: ["htop"] }, placement: "tab" }),
    ).toEqual({
      target: { kind: "pane", type: "terminal", config: { argv: ["htop"] } },
      placement: "tab",
      duplicate: true,
    });
  });

  test("refuses a missing type", () => {
    expect(() => newPaneRequest({})).toThrow("type");
  });

  test("refuses a config that is not an object", () => {
    expect(() => newPaneRequest({ type: "terminal", config: ["x"] })).toThrow("config");
  });

  test("refuses an unknown placement", () => {
    expect(() => newPaneRequest({ type: "terminal", placement: "left" })).toThrow("placement");
  });
});
