import { describe, expect, test } from "bun:test";
import {
  applyPalette,
  fillPlaceholders,
  missingPaletteVariables,
  PALETTE_VARIABLES,
  paletteMeta,
} from "./themes-derive.ts";

const BASE = ":root {\n  --size: 14px;\n}\n\n.x {\n  color: var(--fg);\n}\n";
const PALETTE = "/* title: Sand Dawn\n * scheme: light\n */\n:root {\n  --fg: #111;\n}\n";

describe("theme derivation", () => {
  test("reads the title and scheme from a palette's leading comment", () => {
    expect(paletteMeta(PALETTE)).toEqual({ title: "Sand Dawn", scheme: "light" });
  });

  test("rejects a palette with no scheme", () => {
    expect(() => paletteMeta("/* title: X */\n:root {\n}\n")).toThrow("scheme");
  });

  test("appends the palette's declarations to the base's :root and copies every other rule", () => {
    expect(applyPalette(BASE, PALETTE)).toBe(
      ":root {\n  --size: 14px;\n\n  --fg: #111;\n}\n\n.x {\n  color: var(--fg);\n}\n",
    );
  });

  test("rejects a variable declared by both the base and the palette", () => {
    expect(() => applyPalette(BASE, ":root {\n  --size: 1px;\n}\n")).toThrow("--size");
  });

  test("lists the hues and roles a palette leaves unset", () => {
    const all = PALETTE_VARIABLES.map((name) => `  ${name}: #000;`).join("\n");
    expect(missingPaletteVariables(`:root {\n${all}\n}\n`)).toEqual([]);
    const partial = all.replace("  --pane-ade-color-accent: #000;\n", "");
    expect(missingPaletteVariables(`:root {\n${partial}\n}\n`)).toEqual([
      "--pane-ade-color-accent",
    ]);
  });

  test("fills placeholders and rejects an unknown one", () => {
    expect(fillPlaceholders("a {{x}} b", { x: "1" })).toBe("a 1 b");
    expect(() => fillPlaceholders("{{y}}", {})).toThrow("{{y}}");
  });
});
