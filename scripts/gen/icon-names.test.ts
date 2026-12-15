import { describe, expect, test } from "bun:test";
import { iconNamesInSource } from "./icon-names.ts";

describe("icon name extraction", () => {
  test("finds literal name, icon property and ICON constant forms", () => {
    const source = ['<Icon name="plus" />', 'icon: "monitor",', 'const SAVE_ICON = "save";'].join(
      "\n",
    );

    expect(iconNamesInSource(source)).toEqual(["monitor", "plus", "save"]);
  });

  test("finds icon values inside a conditional expression", () => {
    const source =
      '<Icon name={severity === "error" ? "circle-alert" : "info"} aria-hidden="true" />';

    expect(iconNamesInSource(source)).toEqual(["circle-alert", "info"]);
  });

  test("does not turn comparison operands into icon names", () => {
    const source = '<Icon name={severity === "error" ? "circle-alert" : "info"} />';

    expect(iconNamesInSource(source)).toEqual(["circle-alert", "info"]);
  });

  test("finds both icons of an icon property that switches on state", () => {
    const source = [
      'icon: showHidden ? "eye" : "eye-off",',
      'icon: layout === "split" ? "columns-2" : "rows-2",',
    ].join("\n");

    expect(iconNamesInSource(source)).toEqual(["columns-2", "eye", "eye-off", "rows-2"]);
  });

  test("leaves an icon property without a conditional to the literal form", () => {
    expect(iconNamesInSource("icon: item.icon,")).toEqual([]);
  });

  test("leaves a dynamic variable alone", () => {
    expect(iconNamesInSource("<Icon name={icon} />")).toEqual([]);
  });
});
