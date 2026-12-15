/*
 * NOTE: The git contract: the service other panes may call and the value types it
 * trades in. Everything under this folder imports only zod, `@pane-ade/sdk` and its
 * own files, so the folder can be copied verbatim for a pane that replaces
 * or consumes git.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { GitService } from "./service.ts";
import { GIT_CONTRACT } from "./wire.ts";

/** The `view` of a file open that asks for its changes; the git pane answers it. */
export const DIFF_VIEW = "diff";

/** The config of a `REVIEW_PANE_TYPE` pane a pane asks for: the range to review. */
export interface ReviewTarget {
  workspaceId: string;
  /** The absolute folder the range is read in; absent means the workspace folder. */
  root?: string;
  /** A git revision range: `A` (against the working tree), `A..B` or `A...B`. */
  range: string;
}

/**
 * The `view.data` of an open that asks for `DIFF_VIEW`: the file whose changes
 * to show, and optionally the git revision range (`A`, `A..B`, `A...B`) to show
 * them against; without one, HEAD against the working tree.
 */
export interface DiffTarget {
  workspaceId: string;
  /** The absolute folder `path` is relative to; absent means the workspace folder. */
  root?: string;
  /** Path relative to the root with forward slashes. */
  path: string;
  range?: string;
}

export const GIT = serviceKey<GitService>("git", { contract: GIT_CONTRACT });
export {
  compareChangePaths,
  MAX_RANGE_LENGTH,
  parseReviewView,
  REVIEW_PANE_TYPE,
  type ReviewMatch,
  rangeSchema,
  reviewIdentityShape,
  reviewMatches,
} from "./review.ts";
export type { GitService } from "./service.ts";
export {
  type FileDiff,
  type FileDiffStatus,
  type FilePatch,
  fileDiffSchema,
  fileDiffStatuses,
  filePatchSchema,
  type GitChange,
  type GitChangeStatus,
  type GitChanges,
  type GitSyncStatus,
  gitChangeStatuses,
  gitChangesSchema,
  gitSyncStatusSchema,
  type LineStats,
} from "./types.ts";
export { GIT_CONTRACT };
