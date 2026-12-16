import { describe, expect, test } from "bun:test";
import { cssHooksPage } from "./css-hooks.ts";

// @unit cli.css-hooks-test The binary prints the css-hooks index and each page by name
describe("pane-ade ref css-hooks", () => {
  test("prints the index when no page is named", () => {
    expect(cssHooksPage(undefined)).toContain("data-pane-ade-slot");
  });

  test("prints a page by the name the index links it with", () => {
    expect(cssHooksPage("./panes/terminal.md")).toBe(cssHooksPage("panes/terminal"));
  });

  test("an unknown page lists the pages", () => {
    expect(() => cssHooksPage("nope")).toThrow(/pages: .*layout/);
  });
});
