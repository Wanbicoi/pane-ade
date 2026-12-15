import { z } from "zod";

export const gitChangeStatuses = ["modified", "added", "deleted", "untracked", "conflict"] as const;

const gitChangeStatusSchema = z.enum(gitChangeStatuses);

export type GitChangeStatus = z.infer<typeof gitChangeStatusSchema>;

const lineStatsSchema = z.object({
  added: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
});

export type LineStats = z.infer<typeof lineStatsSchema>;

const gitChangeSchema = z.object({
  /** Workspace-relative path with forward slashes. */
  path: z.string(),
  status: gitChangeStatusSchema,
  /** Lines the change adds and deletes; absent for a binary or untracked file, or when git could not count. */
  stats: lineStatsSchema.optional(),
});

export type GitChange = z.infer<typeof gitChangeSchema>;

export const gitChangesSchema = z.object({
  /** False when the workspace root is not inside a git work tree. */
  repo: z.boolean(),
  changes: z.array(gitChangeSchema),
  truncated: z.boolean(),
});

export type GitChanges = z.infer<typeof gitChangesSchema>;

export const fileDiffStatuses = ["ok", "binary", "too-large"] as const;

const fileDiffStatusSchema = z.enum(fileDiffStatuses);

export type FileDiffStatus = z.infer<typeof fileDiffStatusSchema>;

export const fileDiffSchema = z.object({
  status: fileDiffStatusSchema,
  /** HEAD content; null when the file has no committed version. */
  base: z.string().nullable(),
  /** Working tree content; null when the file is deleted. */
  current: z.string().nullable(),
});

export type FileDiff = z.infer<typeof fileDiffSchema>;

export const filePatchSchema = z.object({
  status: fileDiffStatusSchema,
  /** The file's changes as a unified diff with a few lines of context; empty unless `status` is `ok`. */
  patch: z.string(),
});

export type FilePatch = z.infer<typeof filePatchSchema>;

/** @public Part of the git contract, consumed by panes that show the branch. */
export const gitSyncStatusSchema = z.object({
  /** False when the workspace root is not inside a git work tree. */
  repo: z.boolean(),
  /** The checked-out branch; null when HEAD is detached or the repository is unborn. */
  branch: z.string().nullable(),
  /** The remote-tracking branch the branch follows, such as `origin/main`. */
  upstream: z.string().nullable(),
  /** Commits the branch has that its upstream lacks; null when there is no upstream. */
  ahead: z.number().int().nonnegative().nullable(),
  /** Commits the upstream has that the branch lacks; null when there is no upstream. */
  behind: z.number().int().nonnegative().nullable(),
  /** When the last fetch wrote its refs, in epoch milliseconds; null before any fetch. */
  fetchedAt: z.number().nullable(),
  /** Why the last fetch failed; null when it succeeded, was skipped, or never ran. */
  error: z.string().nullable(),
});

export type GitSyncStatus = z.infer<typeof gitSyncStatusSchema>;
