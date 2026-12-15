import { type PaneDefinition, parseWithSchema } from "@pane-ade/sdk";
import { z } from "zod";
import {
  type FileDiff,
  type FilePatch,
  fileDiffSchema,
  filePatchSchema,
  type GitChanges,
  gitChangesSchema,
  rangeSchema,
} from "./contract/index.ts";

/** How a diff pane lays out its two sides: one merge column, or the base beside the current text. */
export const diffLayouts = ["unified", "split"] as const;

export type DiffLayout = (typeof diffLayouts)[number];

/** The keys a diff pane and a review share for how a diff is drawn. */
export const diffViewShape = {
  layout: z.enum(diffLayouts).optional().meta({
    description:
      "How diffs show their two sides: `unified` (the default) in one column, or `split` with the base on the left and the current text on the right.",
  }),
  ignoreWhitespace: z.boolean().optional().meta({
    description:
      "When true, lines that differ only in whitespace count as unchanged, like `git diff -w`. Off by default.",
  }),
  wrap: z.boolean().optional().meta({
    description: "When true, long lines wrap instead of scrolling sideways. Off by default.",
  }),
};

/** How a diff is drawn, as a diff pane and a review keep it in their config. */
export type DiffViewConfig = z.infer<z.ZodObject<typeof diffViewShape>>;

/**
 * Describe a diff pane config: one workspace file, shown against HEAD, or
 * against the git revision range (`A`, `A..B`, `A...B`) in `range`. `root` (an
 * absolute folder on the workspace's host) is the checkout `path` belongs to;
 * without it that is the workspace folder. `workspaceId` defaults to the
 * pane's own workspace and picks the host.
 */
export const diffPaneConfigSchema = z.object({
  path: z.string().nullish(),
  workspaceId: z.string().nullish(),
  root: z.string().min(1).nullish(),
  range: rangeSchema.nullish(),
  against: z.string().min(1).nullish().meta({
    description:
      "A file to compare `path` against instead of git: it is the base side and `path` the current one. A relative path starts at the workspace folder, and `range` is ignored.",
  }),
  ...diffViewShape,
});

export type DiffPaneConfig = z.infer<typeof diffPaneConfigSchema>;

export const diffPaneDefinition: PaneDefinition<"diff", DiffPaneConfig> = {
  type: "diff",
  defaultConfig: {},
  configSchema: diffPaneConfigSchema,
  traits: { narrow: true },
};

// @unit git.parse-diff Validate a file diff response
export function parseFileDiff(raw: unknown): FileDiff | null {
  return parseWithSchema(fileDiffSchema, raw);
}

// @unit git.parse-patch Validate a file patch response
export function parseFilePatch(raw: unknown): FilePatch | null {
  return parseWithSchema(filePatchSchema, raw);
}

// @unit git.parse-changes Validate a changed-file list response
export function parseGitChanges(raw: unknown): GitChanges | null {
  return parseWithSchema(gitChangesSchema, raw);
}
