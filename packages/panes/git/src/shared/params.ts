import { z } from "zod";
import { rangeSchema } from "./contract/index.ts";

const path = z
  .string()
  .min(1)
  .max(4096)
  .meta({ description: "The file to read, relative to `root` (or the workspace folder)." });
const root = z.string().min(1).max(4096).optional().meta({
  description: "The folder the path and range are read in; absent means the workspace folder.",
});
const range = rangeSchema.optional().meta({
  description:
    "A git revision range such as `main...HEAD`; absent means HEAD against the working tree.",
});

export const gitReadDiffParams = z.object({
  workspaceId: z.string(),
  path,
  root,
  range,
  against: z.string().min(1).max(4096).optional().meta({
    description: "A file to read as the base side instead of git; `path` is then the other side.",
  }),
});

export type GitReadDiffParams = z.infer<typeof gitReadDiffParams>;

export const gitReadPatchParams = z.object({
  workspaceId: z.string(),
  path,
  root,
  range,
  ignoreWhitespace: z
    .boolean()
    .optional()
    .meta({ description: "Count lines that differ only in whitespace as unchanged." }),
  fresh: z.boolean().optional().meta({
    description: "Resolve the range again instead of reusing what an earlier read resolved.",
  }),
});

export type GitReadPatchParams = z.infer<typeof gitReadPatchParams>;

export const gitListChangesParams = z.object({
  workspaceId: z.string(),
  root: z.string().min(1).max(4096).optional().meta({
    description: "The folder whose changes are listed; absent means the workspace folder.",
  }),
  range,
});

export type GitListChangesParams = z.infer<typeof gitListChangesParams>;
