import { describe, expect, test } from "bun:test";
import type { PaneAdeConfig } from "@pane-ade/core";
import { BUNDLED_THEMES } from "./bundled-themes.gen.ts";
import { readCustomCss, themeReport } from "./custom-css.ts";

function configWith(ui: unknown): PaneAdeConfig {
  // NOTE: The kernel reads only `sections.ui`, so the rest of the config is not built.
  // rules: TS-04 exception — a partial config is enough for a reader of one section;
  // remove when PaneAdeConfig has a test builder.
  return { sections: { ui } } as unknown as PaneAdeConfig;
}

// @unit config.bundled-themes-test A built-in theme is the css the binary carries, with no file
describe("built-in themes", () => {
  test("every generated theme is bundled under its style and palette name", () => {
    expect(Object.keys(BUNDLED_THEMES)).toContain("tui/rose-pine");
    expect(BUNDLED_THEMES["tui/rose-pine"]).toContain(":root");
  });

  test("a built-in css reads and reports as present, with no file on disk", () => {
    const config = configWith({
      defaultDark: "rose-pine",
      themes: [{ name: "rose-pine", css: "built-in:tui/rose-pine", scheme: "dark" }],
    });
    expect(readCustomCss(config, "dark")?.css).toBe(BUNDLED_THEMES["tui/rose-pine"] ?? "");
    expect(themeReport(config)[0]?.exists).toBe(true);
  });

  test("an unknown built-in name reads as missing", () => {
    const config = configWith({
      themes: [{ name: "nope", css: "built-in:tui/nope", scheme: "dark" }],
    });
    expect(readCustomCss(config, "dark")).toBeNull();
    expect(themeReport(config)[0]?.exists).toBe(false);
  });
});
