import { describe, expect, test } from "bun:test";
import { trimScrollback } from "./session.ts";

const LIMIT = 256 * 1024;

function isLoneSurrogate(char: string | undefined): boolean {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return code >= 0xdc00 && code <= 0xdfff;
}

describe("trimScrollback", () => {
  test("a scrollback under the cap is unchanged", () => {
    const value = "line\n".repeat(10);

    expect(trimScrollback(value)).toBe(value);
  });

  test("a scrollback at the cap is unchanged", () => {
    const value = "a".repeat(LIMIT);

    expect(trimScrollback(value)).toBe(value);
  });

  test("a scrollback over the cap keeps the last 256 KiB", () => {
    const value = `${"a".repeat(1000)}tail`;

    const trimmed = trimScrollback("a".repeat(LIMIT) + value);

    expect(trimmed.length).toBe(LIMIT);
    expect(trimmed.endsWith(value)).toBe(true);
  });

  test("a newline near the cut is used so the replay starts on a line", () => {
    const value = `${"a".repeat(150)}\n${"b".repeat(LIMIT - 1)}`;

    const trimmed = trimScrollback(value);

    expect(trimmed.startsWith("b")).toBe(true);
    expect(trimmed).not.toContain("\n");
    expect(trimmed.length).toBe(LIMIT - 1);
  });

  test("a newline far past the cut is ignored", () => {
    const value = `x${"a".repeat(LIMIT + 5000)}\n${"b".repeat(10)}`;

    const trimmed = trimScrollback(value);

    expect(trimmed.length).toBe(LIMIT);
    expect(trimmed.startsWith("a")).toBe(true);
  });

  test("a cut inside a surrogate pair moves past the pair", () => {
    const value = `😀${"a".repeat(LIMIT - 1)}`;

    const trimmed = trimScrollback(value);

    expect(trimmed.length).toBe(LIMIT - 1);
    expect(isLoneSurrogate(trimmed[0])).toBe(false);
    expect(trimmed).toBe("a".repeat(LIMIT - 1));
  });
});
