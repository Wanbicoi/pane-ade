import { z } from "zod";

/*
 * NOTE: Search procedure inputs live with the pane: the router and the client
 * fragment both type against this schema, so the wire shape has one owner.
 */
export const searchFilesParams = z.object({
  workspaceId: z.string().optional(),
  q: z.string(),
  showHidden: z.boolean().optional(),
  limit: z.number().int().optional(),
  extensions: z.array(z.string()).max(32).optional(),
});

export type SearchFilesParams = z.infer<typeof searchFilesParams>;

export const searchTextParams = z.object({
  workspaceId: z.string().optional(),
  q: z.string(),
  showHidden: z.boolean().optional(),
  limit: z.number().int().optional(),
  paths: z.array(z.string().max(4096)).max(200).optional(),
});

export type SearchTextParams = z.infer<typeof searchTextParams>;
