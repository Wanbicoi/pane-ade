import { describe, expect, test } from "bun:test";
import { plainText } from "./plain-text.ts";

// @unit terminal.plain-text-test Output reads as the text the user sees
describe("plainText", () => {
  test("drops escape codes and keeps what a carriage return overwrote last", () => {
    expect(plainText("\u001b[32mok\u001b[0m\r\nfetch 10%\rfetch 100%\r\n$ ")).toBe(
      "ok\nfetch 100%\n$ ",
    );
  });

  test("keeps only the last lines when asked", () => {
    expect(plainText("a\nb\nc", 2)).toBe("b\nc");
  });
});
