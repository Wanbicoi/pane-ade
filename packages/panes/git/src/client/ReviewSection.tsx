import { type ReactElement, useState } from "react";
import type { GitChange } from "../shared/index.ts";
import { readDiff } from "./api.ts";
import type { DiffViewSettings } from "./diff-view-settings.ts";
import { PatchView } from "./PatchView.tsx";
import { changedLinesOf, LARGE_DIFF_LINES } from "./patch-hunks.ts";
import { ReviewSectionView } from "./ReviewSectionView.tsx";
import { useNearViewport } from "./useNearViewport.ts";
import { usePatch } from "./usePatch.ts";
import { useRevealSection } from "./useRevealSection.ts";

interface Props {
  workspaceId: string;
  root: string | null;
  range: string;
  change: GitChange;
  /** Set while this is the file an explorer asked for; a new value scrolls here again. */
  reveal: string | undefined;
  view: DiffViewSettings;
  refresh: number;
}

// @unit git.review-section Load one file's patch once it is near the screen, and keep it foldable
// A deleted file starts folded, since its content is rarely what a review is
// after, and a diff of many hundreds of changed lines waits behind a button,
// so one generated file does not bury the files below it. The change list's
// line counts decide that before anything is fetched; a file without counts
// (an untracked one) is decided once its patch is here. Unfolding a deleted
// file loads it. Selecting the file elsewhere scrolls here.
export function ReviewSection({
  workspaceId,
  root,
  range,
  change,
  reveal,
  view,
  refresh,
}: Props): ReactElement {
  // @call git.use-near-viewport Wait until the section is near the screen
  const { ref, near } = useNearViewport();
  const [collapsed, setCollapsed] = useState(change.status === "deleted");
  const [showLarge, setShowLarge] = useState(false);
  const countedLines = change.stats ? change.stats.added + change.stats.deleted : null;
  const heldByCount = !showLarge && countedLines !== null && countedLines > LARGE_DIFF_LINES;
  // @call git.use-patch Load the patch when it is near, unfolded and not held back
  const status = usePatch({
    workspaceId,
    path: near && !collapsed && !heldByCount ? change.path : null,
    range,
    root,
    ignoreWhitespace: view.ignoreWhitespace,
    refresh,
  });
  const file = status.kind === "ready" ? status.file : null;
  const patchLines = file ? changedLinesOf(file.hunks) : null;
  const heldByPatch = !showLarge && patchLines !== null && patchLines > LARGE_DIFF_LINES;

  // @call git.use-reveal-section Jump here when the file is selected
  useRevealSection(ref, reveal);

  const loadOldSide = async (): Promise<string | null> => {
    // @call git.read-diff Read the file's old side to show the lines between hunks
    const diff = await readDiff(workspaceId, change.path, range, root ?? undefined);
    return diff.base;
  };

  const patch =
    status.kind === "ready" && file && file.hunks.length > 0 && !heldByPatch ? (
      // @call git.patch-view Draw the changed hunks, with the hidden lines shown on request
      <PatchView
        key={status.patch.patch}
        path={change.path}
        type={file.type}
        hunks={file.hunks}
        layout={view.layout}
        wrap={view.wrap}
        loadBase={loadOldSide}
      />
    ) : null;

  return (
    // @call git.review-section-view Render the header and the diff
    <ReviewSectionView
      change={change}
      selected={reveal !== undefined}
      collapsed={collapsed}
      onToggleCollapsed={() => setCollapsed((current) => !current)}
      status={status}
      largeLines={heldByCount ? countedLines : heldByPatch ? patchLines : null}
      onShowLarge={() => setShowLarge(true)}
      patch={patch}
      sectionRef={ref}
    />
  );
}
