/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import { openExternalUrl } from "./open-external.ts";

function deps() {
  const open = mock(() => null);
  const report = mock((_error: Error, _options: { severity: "warning"; source: string }) => null);
  return { open, report, injected: { open: open as unknown as typeof window.open, report } };
}

describe("openExternalUrl", () => {
  test("opens an https URL in a new tab without an opener", () => {
    const { open, report, injected } = deps();
    expect(openExternalUrl("https://example.com/a", injected)).toBe(true);
    expect(open).toHaveBeenCalledWith("https://example.com/a", "_blank", "noopener,noreferrer");
    expect(report).not.toHaveBeenCalled();
  });

  test("refuses other schemes and empty text with a warning", () => {
    for (const text of ["javascript:alert(1)", "src/a.ts", ""]) {
      const { open, report, injected } = deps();
      expect(openExternalUrl(text, injected)).toBe(false);
      expect(open).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledTimes(1);
      expect(report.mock.calls[0]?.[1]).toEqual({
        severity: "warning",
        source: "web.openExternal",
      });
    }
  });
});
