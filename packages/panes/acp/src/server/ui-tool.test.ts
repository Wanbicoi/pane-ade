import { describe, expect, test } from "bun:test";
import { checkUiProgram } from "./ui-tool.ts";

describe("checkUiProgram", () => {
  test("a program of catalog parts passes", () => {
    const code = [
      'root = Card("Review", [verdict, Row([files, issues]), next])',
      'verdict = Callout("Ready to merge", "Two small notes", "good")',
      'files = Stat("Files", "4")',
      'issues = Stat("Issues", "0", "good")',
      'next = Button("Merge", Action([@ToAssistant("Merge it")]), "primary")',
    ].join("\n");
    expect(checkUiProgram(code)).toEqual([]);
  });

  test("an unknown part names the parts there are", () => {
    const errors = checkUiProgram('root = Card("x", [Stack([])])');
    expect(errors.join("\n")).toContain("Stack");
    expect(errors.join("\n")).toContain("Available components");
  });

  test("images, steps, tags, tabs and accordions are catalog parts", () => {
    const parts = [
      'root = Card("Parts", [Image("shots/a.png", "A", "The first"), Gallery([Image("/w/b.png")]),',
      'Steps([StepsItem("Build", undefined, "done"), StepsItem("Test", "38 left", "active")]),',
      'Row([Tag("new", "good"), Tag("draft")]), Separator(),',
      'Tabs([TabItem("Chart", [BarChart(["a"], [Series("n", [1])])]), TabItem("Text", [Text("x")])]),',
      'Accordion([AccordionItem("More", [Row([Stat("a", "1")])], true)])])',
    ].join(" ");
    expect(checkUiProgram(parts)).toEqual([]);
  });

  test("an image names a file, absolute, relative or on a drive, never a URL", () => {
    for (const path of ["shots/a.png", "/w/a.png", "C:/w/a.png"]) {
      expect(checkUiProgram(`root = Card("t", [Image("${path}")])`)).toEqual([]);
    }
    for (const url of ["https://x.test/a.png", "data:image/png;base64,AA", "file:///a.png"]) {
      expect(checkUiProgram(`root = Card("t", [Image("${url}")])`).join("\n")).toContain(
        "a file path, not a URL",
      );
    }
  });

  test("a program with no root says so", () => {
    expect(checkUiProgram("").length).toBeGreaterThan(0);
  });
});
