import { stripVTControlCharacters } from "node:util";

// @unit terminal.plain-text Turn raw terminal output into the text a reader sees
// Escape codes go. A carriage return keeps only what was written after it on its
// line, the way a progress bar overwrites itself. `lines` keeps the last lines only.
export function plainText(raw: string, lines?: number): string {
  const rows = stripVTControlCharacters(raw)
    .split("\n")
    .map((row) => row.replace(/\r$/, "").split("\r").at(-1) ?? "");
  return (lines === undefined ? rows : rows.slice(-lines)).join("\n");
}
