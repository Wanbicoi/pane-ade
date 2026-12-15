import { z } from "zod";

export const fileHitSchema = z.object({
  path: z.string(),
  relative: z.string(),
});

export type FileHit = z.infer<typeof fileHitSchema>;

export const searchFilesResponseSchema = z.object({ files: z.array(fileHitSchema) });

type SearchFilesResponse = z.infer<typeof searchFilesResponseSchema>;

export function parseSearchFilesResponse(raw: unknown): SearchFilesResponse | null {
  const result = searchFilesResponseSchema.safeParse(raw);
  return result.success ? result.data : null;
}

const textHitSchema = z.object({
  path: z.string(),
  relative: z.string(),
  line: z.number().int(),
  col: z.number().int(),
  text: z.string(),
});

export type TextHit = z.infer<typeof textHitSchema>;

export const searchTextResponseSchema = z.object({
  matches: z.array(textHitSchema),
  /** True when the search stopped before covering the workspace: a timeout or a cancellation. */
  partial: z.boolean(),
});

export type TextSearchResult = z.infer<typeof searchTextResponseSchema>;

type SearchTextResponse = z.infer<typeof searchTextResponseSchema>;

export function parseSearchTextResponse(raw: unknown): SearchTextResponse | null {
  const result = searchTextResponseSchema.safeParse(raw);
  return result.success ? result.data : null;
}
