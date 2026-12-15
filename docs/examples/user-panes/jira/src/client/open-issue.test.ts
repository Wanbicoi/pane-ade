import { describe, expect, test } from "bun:test";
import { issueKeyArg, linkFrom } from "./open-issue.ts";

describe("issueKeyArg", () => {
  test("reads the key from a link's arguments, trimmed and upper-cased", () => {
    expect(issueKeyArg({ key: " proj-123 " })).toBe("PROJ-123");
  });

  test("is undefined without a key, so the command asks for one", () => {
    expect(issueKeyArg(undefined)).toBeUndefined();
    expect(issueKeyArg({})).toBeUndefined();
    expect(issueKeyArg({ key: "   " })).toBeUndefined();
    expect(issueKeyArg({ key: 42 })).toBeUndefined();
  });
});

describe("linkFrom", () => {
  test("a link opens its issue beside the pane it was clicked in, as a split or a tab", () => {
    expect(linkFrom({ key: "PROJ-1", sourcePaneId: "p_acp", placement: "split" })).toEqual({
      paneId: "p_acp",
      how: "split",
    });
    expect(linkFrom({ key: "PROJ-1", sourcePaneId: "p_acp", placement: "tab" })).toEqual({
      paneId: "p_acp",
      how: "tab",
    });
  });

  test("a link with no placement opens as a tab of the clicked pane's stack", () => {
    expect(linkFrom({ key: "PROJ-1", sourcePaneId: "p_acp" })).toEqual({
      paneId: "p_acp",
      how: "tab",
    });
  });

  test("a command without a source pane opens the issue with no source", () => {
    expect(linkFrom({ key: "PROJ-1" })).toBeUndefined();
    expect(linkFrom(undefined)).toBeUndefined();
  });
});
