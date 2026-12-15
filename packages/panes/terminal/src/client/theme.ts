import type { ITheme } from "@xterm/xterm";

type AnsiThemeKey =
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "magenta"
  | "cyan"
  | "white"
  | "brightBlack"
  | "brightRed"
  | "brightGreen"
  | "brightYellow"
  | "brightBlue"
  | "brightMagenta"
  | "brightCyan"
  | "brightWhite";

// NOTE: xterm theme key -> custom CSS var suffix. Programs address colours by ANSI
// index, so the pane needs the same palette the outer terminal uses or named
// colours (git, starship, ls, oh-my-zsh, p10k) render with xterm's defaults.
const ANSI_SLOTS: ReadonlyArray<readonly [AnsiThemeKey, string]> = [
  ["black", "black"],
  ["red", "red"],
  ["green", "green"],
  ["yellow", "yellow"],
  ["blue", "blue"],
  ["magenta", "magenta"],
  ["cyan", "cyan"],
  ["white", "white"],
  ["brightBlack", "bright-black"],
  ["brightRed", "bright-red"],
  ["brightGreen", "bright-green"],
  ["brightYellow", "bright-yellow"],
  ["brightBlue", "bright-blue"],
  ["brightMagenta", "bright-magenta"],
  ["brightCyan", "bright-cyan"],
  ["brightWhite", "bright-white"],
];

// @unit terminal.ansi-theme Read the 16 ANSI palette slots from custom CSS vars
// Unset vars stay undefined so xterm keeps its built-in colour for
// that slot; a theme only opts into palette control by defining them.
export function readAnsiTheme(
  style: Pick<CSSStyleDeclaration, "getPropertyValue">,
): Partial<ITheme> {
  const theme: Partial<ITheme> = {};
  for (const [key, name] of ANSI_SLOTS) {
    const value = style.getPropertyValue(`--pane-ade-terminal-${name}`).trim();
    if (value !== "") theme[key] = value;
  }
  return theme;
}
