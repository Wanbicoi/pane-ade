import { trpcSend } from "@pane-ade/ui";
import type { DiffLayout, DiffViewConfig } from "../shared/index.ts";

/** What a diff is drawn with, and the buttons that change it. */
export interface DiffViewSettings {
  layout: DiffLayout;
  wrap: boolean;
  ignoreWhitespace: boolean;
  onToggleLayout: () => void;
  onToggleWrap: () => void;
  onToggleIgnoreWhitespace: () => void;
}

// @unit git.diff-view-settings Read how a pane draws its diffs, and give it the buttons that change that
// The pane keeps the choice in its own config, so it survives a reload and a duplicate. The
// diff pane and the review share this, so a setting means the same in both.
export function diffViewSettings<Config extends DiffViewConfig>(
  paneId: string,
  config: Config,
): DiffViewSettings {
  const layout = config.layout ?? "unified";
  const wrap = config.wrap === true;
  const ignoreWhitespace = config.ignoreWhitespace === true;
  const store = (change: DiffViewConfig): void => {
    // @call server.app-update-pane Store the choice in the pane config
    trpcSend("pane.update", { paneId, config: { ...config, ...change } });
  };
  return {
    layout,
    wrap,
    ignoreWhitespace,
    onToggleLayout: () => store({ layout: layout === "split" ? "unified" : "split" }),
    onToggleWrap: () => store({ wrap: !wrap }),
    onToggleIgnoreWhitespace: () => store({ ignoreWhitespace: !ignoreWhitespace }),
  };
}
