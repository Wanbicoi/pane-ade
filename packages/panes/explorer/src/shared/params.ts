import { rangeSchema } from "@pane-ade/contracts/git";
import { z } from "zod";

/*
 * NOTE: Explorer procedure inputs live with the pane: the router and the client
 * fragment both type against these schemas, so the wire shape has one owner.
 */

const treeRoot = z.string().min(1).max(4096);

export const explorerListParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  dir: z.string().min(1).max(4096),
  relative: z.string().max(4096),
  showHidden: z.boolean().optional(),
});

export const explorerWatchParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  root: treeRoot,
  paths: z.array(z.string().max(4096)).max(500),
});

export const explorerGitChangesParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  range: rangeSchema.optional(),
});

export const explorerGitStatusParams = z.object({
  workspaceId: z.string(),
  root: treeRoot,
  fetch: z.boolean(),
});

export type ExplorerListParams = z.infer<typeof explorerListParams>;
export type ExplorerWatchParams = z.infer<typeof explorerWatchParams>;
export type ExplorerGitChangesParams = z.infer<typeof explorerGitChangesParams>;
export type ExplorerGitStatusParams = z.infer<typeof explorerGitStatusParams>;
