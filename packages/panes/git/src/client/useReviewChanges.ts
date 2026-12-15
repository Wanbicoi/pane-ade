import { errorMessage } from "@pane-ade/sdk";
import { useEffect, useState } from "react";
import { compareChangePaths } from "../shared/contract/index.ts";
import { readChanges } from "./api.ts";
import type { ReviewList } from "./ReviewView.tsx";

// @unit git.use-review-changes Load the files a revision range changes
// Starts loading on mount. A caller that changes the workspace, root or range
// remounts it (by key), so the list never shows the previous range's files.
export function useReviewChanges(
  workspaceId: string,
  range: string,
  root: string | null,
  /** A counter whose change loads the list again; the list on screen stays until it arrives. */
  refresh = 0,
): ReviewList {
  const [list, setList] = useState<ReviewList>({ kind: "loading" });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `refresh` loads the same list again
  useEffect(() => {
    let cancelled = false;
    // @call git.read-changes Load the files the range changes
    readChanges(workspaceId, range, root ?? undefined)
      .then((result) => {
        if (cancelled) return;
        if (!result.repo) {
          setList({ kind: "error", message: "workspace is not a git repository" });
          return;
        }
        // The explorer lists the same files as a tree; this column reads in its order.
        const changes = [...result.changes].sort((a, b) => compareChangePaths(a.path, b.path));
        setList({ kind: "ready", changes, truncated: result.truncated });
      })
      .catch((reason: unknown) => {
        if (!cancelled) setList({ kind: "error", message: errorMessage(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, range, root, refresh]);

  return list;
}
