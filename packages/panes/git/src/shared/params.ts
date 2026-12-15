import { z } from "zod";
import { rangeSchema } from "./contract/index.ts";

export const gitReadDiffParams = z.object({
  workspaceId: z.string(),
  path: z.string().min(1).max(4096),
  /** The folder the path and range are read in; absent means the workspace folder. */
  root: z.string().min(1).max(4096).optional(),
  range: rangeSchema.optional(),
  /** A file to read as the base side instead of git; `path` is then the other side. */
  against: z.string().min(1).max(4096).optional(),
});

export type GitReadDiffParams = z.infer<typeof gitReadDiffParams>;

export const gitReadPatchParams = z.object({
  workspaceId: z.string(),
  path: z.string().min(1).max(4096),
  /** The folder the path and range are read in; absent means the workspace folder. */
  root: z.string().min(1).max(4096).optional(),
  range: rangeSchema.optional(),
  /** Count lines that differ only in whitespace as unchanged. */
  ignoreWhitespace: z.boolean().optional(),
  /** Resolve the range again instead of reusing what an earlier read resolved. */
  fresh: z.boolean().optional(),
});

export type GitReadPatchParams = z.infer<typeof gitReadPatchParams>;

export const gitListChangesParams = z.object({
  workspaceId: z.string(),
  /** The folder whose changes are listed; absent means the workspace folder. */
  root: z.string().min(1).max(4096).optional(),
  range: rangeSchema.optional(),
});

export type GitListChangesParams = z.infer<typeof gitListChangesParams>;
