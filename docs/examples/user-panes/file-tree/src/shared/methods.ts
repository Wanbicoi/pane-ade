import { z } from "@pane-ade/sdk/server";

/*
 * One schema per server method. The host checks every call against this map before it reaches
 * the pane's process, the server reuses the params to type its handlers, and the client imports
 * `typeof methods` (type only) to type `paneClient`.
 */
export const listParams = z.object({
  workspaceId: z.string(),
  /** Workspace-relative directory; "" is the root. */
  path: z.string(),
  showHidden: z.boolean().default(false),
});

export const watchParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  path: z.string(),
});

const treeEntry = z.object({
  name: z.string(),
  /** Absolute path, ready to hand to the editor. */
  path: z.string(),
  kind: z.enum(["dir", "file"]),
});

export const methods = {
  list: { params: listParams, result: z.array(treeEntry) },
  watch: { params: watchParams, result: z.boolean() },
  unwatch: { params: watchParams, result: z.boolean() },
};
