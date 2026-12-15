import { themeNamesOf } from "@pane-ade/core";
import { clientState } from "./active.ts";

/** A configured theme, as the search lists it. */
interface ThemeChoice {
  name: string;
  /** Whether it is the theme showing now: the preview, else none (the configured one applies). */
  previewed: boolean;
}

// @unit ui.theme-choices List the configured themes
/** The themes the ui config lists, in order, with the previewed one marked. */
export function themeChoices(): ThemeChoice[] {
  const state = clientState();
  return themeNamesOf(state.config?.sections.ui).map((name) => ({
    name,
    previewed: name === state.themePreview,
  }));
}

// @unit ui.preview-theme Preview a theme until reload
// Runtime only, like `theme.try`: nothing is saved.
/** Show the named theme until the next reload. */
export function previewTheme(name: string): void {
  clientState().setThemePreview(name);
}
