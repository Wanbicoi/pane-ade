import { PaneAdeError } from "@pane-ade/core";
import { CSS_HOOK_PAGES } from "./css-hooks.gen.ts";

// @unit cli.css-hooks Print a css-hooks page of this build
// The pages are generated from the markup this version renders and carried by the binary, so a
// theme author reads the slots, states and variables of the pane-ade they run. No page prints
// the index (`README`), which links the others by their page names.
export function cssHooksPage(page: string | undefined): string {
  const name = (page ?? "README").replace(/\.md$/, "").replace(/^(\.\.?\/)+/, "");
  const text = CSS_HOOK_PAGES[name];
  if (text !== undefined) return text;
  throw new PaneAdeError(
    `no css-hooks page "${name}"; pages: ${Object.keys(CSS_HOOK_PAGES).join(", ")}`,
  );
}
