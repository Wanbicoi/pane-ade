import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";
import { reviewIdentityShape } from "./contract/index.ts";
import { diffViewShape } from "./diff.ts";

/**
 * Describe a review pane config: every file a git revision range changes, one
 * after another. `range` is `A` (against the working tree), `A..B` or `A...B`.
 * `focus` is the file to scroll to; an explorer on the same range sets it when
 * one of its files is opened. `workspaceId` defaults to the pane's own workspace
 * and picks the host; `root` (an absolute folder on that host) is the checkout
 * the range is read in, so a review can show a worktree from any workspace.
 */
const reviewPaneConfigSchema = z.object({
  ...reviewIdentityShape,
  focus: z.string().nullish().meta({
    description:
      "The file (path relative to `root`) the review scrolls to. An explorer on the same range sets it when one of its files is opened.",
  }),
  focusAt: z.number().optional().meta({
    description:
      "When `focus` was last asked for, as a millisecond timestamp. The explorer refreshes it on every click, so clicking the file the review already shows scrolls to it again.",
  }),
  ...diffViewShape,
});

type ReviewPaneConfig = z.infer<typeof reviewPaneConfigSchema>;

export const reviewPaneDefinition: PaneDefinition<"review", ReviewPaneConfig> = {
  type: "review",
  defaultConfig: {},
  configSchema: reviewPaneConfigSchema,
  traits: { narrow: true },
};
