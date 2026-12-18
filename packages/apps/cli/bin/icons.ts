import { BUNDLED_THEMES } from "@pane-ade/composition/server";
import { builtinIconNames } from "@pane-ade/loader";

// @unit cli.icons-list Print the icon names a pane may use without defining them
// An icon is css, so the names are the `[data-icon]` rules of the built-in themes this build carries.
export function iconList(): string {
  return builtinIconNames(BUNDLED_THEMES).join("\n");
}
