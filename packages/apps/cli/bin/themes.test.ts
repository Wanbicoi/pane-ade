import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportThemes } from "./themes.ts";

// @unit cli.themes-export-test Exporting writes every built-in theme and keeps a user's edits
describe("pane-ade themes export", () => {
  test("writes each built-in theme once and keeps existing files", () => {
    const dir = mkdtempSync(join(tmpdir(), "ade-export-"));
    const first = exportThemes(dir);
    expect(first.written.length).toBe(28);
    const edited = join(dir, "tui", "rose-pine.css");
    writeFileSync(edited, "/* mine */");
    const second = exportThemes(dir);
    expect(second.written.length).toBe(0);
    expect(second.kept.length).toBe(28);
    expect(readFileSync(edited, "utf8")).toBe("/* mine */");
  });
});
