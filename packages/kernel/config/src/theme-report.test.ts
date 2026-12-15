import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PaneAdeConfig } from "@pane-ade/core";
import { themeReport } from "./custom-css.ts";

function configWith(ui: unknown): PaneAdeConfig {
  // NOTE: The kernel reads only `sections.ui`, so the rest of the config is not built.
  // rules: TS-04 exception — a partial config is enough for a reader of one section;
  // remove when PaneAdeConfig has a test builder.
  return { sections: { ui } } as unknown as PaneAdeConfig;
}

// @unit config.theme-report-test The doctor knows which themes apply and whether their files exist
describe("themeReport", () => {
  test("marks the default of each scheme active and flags a missing file", () => {
    const dir = mkdtempSync(join(tmpdir(), "ade-themes-"));
    try {
      const dark = join(dir, "dark.css");
      writeFileSync(dark, "a {}");
      const report = themeReport(
        configWith({
          defaultDark: "night",
          themes: [
            { name: "night", css: dark, scheme: "dark" },
            { name: "day", css: join(dir, "missing.css"), scheme: "light" },
            { name: "dusk", css: dark, scheme: "dark" },
          ],
        }),
      );
      expect(report.map(({ name, active, exists }) => ({ name, active, exists }))).toEqual([
        { name: "night", active: true, exists: true },
        { name: "day", active: true, exists: false },
        { name: "dusk", active: false, exists: true },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("lists nothing when no theme is configured", () => {
    expect(themeReport(configWith(undefined))).toEqual([]);
  });
});
