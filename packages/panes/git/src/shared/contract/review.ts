import { z } from "zod";

/** The pane type that shows every file a git revision range changes, in one column. */
export const REVIEW_PANE_TYPE = "review";

/** The longest git revision range accepted, here and in every procedure input that carries one. */
export const MAX_RANGE_LENGTH = 256;

/** A git revision range as a procedure input or a pane config carries it. The server parses it. */
export const rangeSchema = z.string().min(1).max(MAX_RANGE_LENGTH);

/** The keys that say which checkout's range a review shows; the review's config carries them too. */
export const reviewIdentityShape = {
  workspaceId: z.string().nullish(),
  root: z.string().min(1).nullish(),
  range: rangeSchema.nullish(),
};

/** The review a pane looks for: the checkout's workspace and root, and the range it shows. */
export interface ReviewMatch {
  workspaceId: string;
  /** The absolute folder the range is read in; absent means the workspace folder. */
  root?: string;
  range: string;
}

/**
 * Whether `pane` is a review of this checkout's range, whatever file it is scrolled to.
 * `paneWorkspaceId` is the workspace the pane works in, which a review without its own
 * workspace in its config falls back to.
 */
export function reviewMatches(
  pane: { type: string; config: unknown },
  paneWorkspaceId: string | null,
  wanted: ReviewMatch,
): boolean {
  if (pane.type !== REVIEW_PANE_TYPE) return false;
  const shown = z.object(reviewIdentityShape).safeParse(pane.config ?? {});
  if (!shown.success) return false;
  return (
    (shown.data.workspaceId ?? paneWorkspaceId) === wanted.workspaceId &&
    (shown.data.root ?? undefined) === wanted.root &&
    shown.data.range === wanted.range
  );
}

const reviewViewSchema = z.object({ top: z.string().optional() });

/**
 * Read a review's stored view: `top` is the file at the top of its column, which an
 * explorer on the same range follows. Anything unreadable has no top file.
 */
export function parseReviewView(raw: unknown): { top: string | undefined } {
  const view = reviewViewSchema.safeParse(raw);
  return { top: view.success ? view.data.top : undefined };
}

function segments(path: string): string[] {
  return path.split("/").filter((part) => part !== "" && part !== ".");
}

/**
 * Order two changed paths the way a file tree lists them: at every level folders
 * come before files, then names compare without case. A list sorted with it reads
 * top to bottom like the explorer's changes tree, whichever pane draws it.
 */
export function compareChangePaths(a: string, b: string): number {
  const left = segments(a);
  const right = segments(b);
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    const leftName = left[index] ?? "";
    const rightName = right[index] ?? "";
    const leftIsDir = index < left.length - 1;
    const rightIsDir = index < right.length - 1;
    if (leftIsDir !== rightIsDir) return leftIsDir ? -1 : 1;
    const byName = leftName.localeCompare(rightName, undefined, { sensitivity: "base" });
    if (byName !== 0) return byName;
    if (leftName !== rightName) return leftName < rightName ? -1 : 1;
  }
  return left.length - right.length;
}
