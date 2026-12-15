import { describe, expect, test } from "bun:test";
import {
  forbiddenInSource,
  missingSlots,
  slotsInReadme,
  slotsInTheme,
  topLevelRules,
  wipedStates,
} from "./theme-slots.ts";

describe("theme slot coverage", () => {
  test("reads slots from the README index only", () => {
    const text = [
      "## Pages",
      "| `not-a-slot` |",
      "## Slot index",
      "| Slot | Shown on |",
      "| --- | --- |",
      "| `toast` | [shared](./shared.md) |",
      "| `icon` | [shared](./shared.md) |",
      "## CSS variables",
      "| `not-a-slot` |",
    ].join("\n");

    expect(slotsInReadme(text)).toEqual(["toast", "icon"]);
  });

  test("reads every data-pane-ade-slot selector from a theme", () => {
    const css = [
      '[data-pane-ade-slot="toast"] { color: red; }',
      '[data-pane-ade-slot="toast"] > [data-pane-ade-slot="icon"] { color: blue; }',
    ].join("\n");

    expect([...slotsInTheme(css)].sort()).toEqual(["icon", "toast"]);
  });

  test("flags !important and literal colours, but not in comments", () => {
    expect(forbiddenInSource("/* #fff !important */ a { color: var(--x); }")).toEqual([]);
    expect(forbiddenInSource("a { width: 1px !important; }")).toEqual(["!important"]);
    expect(forbiddenInSource("a { color: #1f1d2e; }")).toEqual(["literal colour #1f1d2e"]);
    expect(forbiddenInSource("a { color: rgb(0 0 0); }")).toEqual(["literal colour rgb("]);
  });

  test("reads top-level rules, folds longhands and skips at-rule blocks", () => {
    const rules = topLevelRules(
      "/* x */ [a], [b] { border-left-color: red; padding: 0 } @media (x) { [c] { color: red } }",
    );
    expect(rules.map((rule) => rule.selector)).toEqual(["[a]", "[b]"]);
    expect([...(rules[0]?.families ?? [])]).toEqual(["border", "padding"]);
  });

  const SHARED_STATE = '[data-pane-ade-slot="tab"][aria-selected="true"] { background: blue }';

  test("flags a style's plain slot rule that hides a shared state", () => {
    const style = topLevelRules('[data-pane-ade-slot="tab"] { background: none }');

    const found = wipedStates(topLevelRules(SHARED_STATE), style);

    expect(found).toEqual([
      '[data-pane-ade-slot="tab"] sets background, so set it in [data-pane-ade-slot="tab"][aria-selected="true"]',
    ]);
  });

  test("flags a style's plain slot rule that hides a shared rule for the slot in a context", () => {
    const shared = topLevelRules(
      '[data-pane-ade-slot="bar"] [data-pane-ade-slot="input"] { background: none }',
    );
    const style = topLevelRules('[data-pane-ade-slot="input"] { background: white }');

    const found = wipedStates(shared, style);

    expect(found).toEqual([
      '[data-pane-ade-slot="input"] sets background, so set it in [data-pane-ade-slot="bar"] [data-pane-ade-slot="input"]',
    ]);
  });

  test("passes once the style sets the property for that state again", () => {
    const style = topLevelRules(
      '[data-pane-ade-slot="tab"] { background: none } [data-pane-ade-slot="tab"][aria-selected="true"] { background: grey }',
    );

    const found = wipedStates(topLevelRules(SHARED_STATE), style);

    expect(found).toEqual([]);
  });

  test("reports only the slots the theme does not style", () => {
    expect(missingSlots(["toast", "icon", "button"], new Set(["button"]))).toEqual([
      "icon",
      "toast",
    ]);
  });
});
