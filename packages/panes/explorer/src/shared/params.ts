import { rangeSchema } from "@pane-ade/contracts/git";
import { z } from "zod";

/*
 * NOTE: Explorer procedure inputs live with the pane: the router and the client
 * fragment both type against these schemas, so the wire shape has one owner.
 */

const treeRoot = z
  .string()
  .min(1)
  .max(4096)
  .meta({ description: "The absolute folder the tree shows, inside the workspace." });
const range = rangeSchema.optional().meta({
  description: "A git revision range such as `main...HEAD`; absent means the working tree changes.",
});

export const explorerListParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  dir: z.string().min(1).max(4096).meta({ description: "The absolute folder to list." }),
  relative: z.string().max(4096).meta({
    description:
      '`dir` relative to `root` ("" for the root itself); ignore rules match against it.',
  }),
  showHidden: z
    .boolean()
    .optional()
    .meta({ description: "Include entries the explorer config hides." }),
});

export const explorerWatchParams = z.object({
  paneId: z.string().meta({ description: "The explorer pane whose watched set this replaces." }),
  workspaceId: z.string(),
  root: treeRoot,
  paths: z.array(z.string().max(4096)).max(500).meta({
    description:
      'The expanded folders to watch, relative to `root` ("" for the root); an empty list watches none.',
  }),
});

export const explorerGitChangesParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  range,
});

export const explorerGitStatusParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  fetch: z.boolean().meta({
    description: "Run `git fetch` first, which contacts the remote with the user's credentials.",
  }),
});

export type ExplorerListParams = z.infer<typeof explorerListParams>;
export type ExplorerWatchParams = z.infer<typeof explorerWatchParams>;
export type ExplorerGitChangesParams = z.infer<typeof explorerGitChangesParams>;
export type ExplorerGitStatusParams = z.infer<typeof explorerGitStatusParams>;
