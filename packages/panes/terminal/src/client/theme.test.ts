import { describe, expect, it } from "bun:test";
import { readAnsiTheme } from "./theme.ts";

function styleWith(vars: Record<string, string>): Pick<CSSStyleDeclaration, "getPropertyValue"> {
  return { getPropertyValue: (name) => vars[name] ?? "" };
}

describe("readAnsiTheme", () => {
  it("maps ANSI vars onto xterm theme keys", () => {
    const theme = readAnsiTheme(
      styleWith({
        "--pane-ade-terminal-black": "#f2e9e1",
        "--pane-ade-terminal-red": "#b4637a",
        "--pane-ade-terminal-bright-black": "#9893a5",
        "--pane-ade-terminal-bright-white": "#575279",
      }),
    );
    expect(theme).toEqual({
      black: "#f2e9e1",
      red: "#b4637a",
      brightBlack: "#9893a5",
      brightWhite: "#575279",
    });
  });

  it("omits unset slots so xterm keeps its defaults", () => {
    expect(readAnsiTheme(styleWith({}))).toEqual({});
  });

  it("trims whitespace the browser leaves in custom properties", () => {
    expect(readAnsiTheme(styleWith({ "--pane-ade-terminal-green": "  #286983  " }))).toEqual({
      green: "#286983",
    });
  });
});
