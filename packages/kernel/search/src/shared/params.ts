import { z } from "zod";

/*
 * NOTE: Search procedure inputs live with the pane: the router and the client
 * fragment both type against this schema, so the wire shape has one owner.
 */
const workspaceId = z
  .string()
  .optional()
  .meta({ description: "The workspace to search; absent means the active workspace." });
const showHidden = z
  .boolean()
  .optional()
  .meta({ description: "Include files the search config hides." });
const limit = z
  .number()
  .int()
  .optional()
  .meta({ description: "The most results to return, clamped to 1 to 200; defaults to 50." });

export const searchFilesParams = z.object({
  workspaceId,
  q: z.string().meta({ description: "The text to look for; longer than 256 characters is cut." }),
  showHidden,
  limit,
  extensions: z
    .array(z.string())
    .max(32)
    .optional()
    .meta({ description: 'Keep only files with these extensions, e.g. ["ts", ".md"].' }),
});

export type SearchFilesParams = z.infer<typeof searchFilesParams>;

export const searchTextParams = z.object({
  workspaceId,
  q: z.string().meta({ description: "The text to look for; longer than 256 characters is cut." }),
  showHidden,
  limit,
  paths: z.array(z.string().max(4096)).max(200).optional().meta({
    description:
      "Absolute files or folders inside the workspace to search instead of all of it; paths outside it are dropped.",
  }),
});

export type SearchTextParams = z.infer<typeof searchTextParams>;
