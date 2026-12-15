import type { HTMLAttributes, ReactElement, Ref } from "react";
import type { GitChange } from "../shared/index.ts";
import type { DiffViewSettings } from "./diff-view-settings.ts";
import { ReviewSection } from "./ReviewSection.tsx";

interface Props {
  workspaceId: string;
  root: string | null;
  range: string;
  changes: GitChange[];
  selected: string | null;
  /** When `selected` was last asked for; a new value scrolls to it again. */
  askedAt: number | undefined;
  /** How every section draws its diff. */
  view: DiffViewSettings;
  /** A counter whose change reads every section's diff again. */
  refresh: number;
  /** The column, so the review can tell a selection in it from one elsewhere. */
  columnRef?: Ref<HTMLDivElement>;
  /** Listeners on the scrolling column, such as the ones that report where the reader is. */
  columnProps?: HTMLAttributes<HTMLDivElement>;
}

// @unit git.review-all Show every changed file's diff in one scrolling column
// Each file is a section that loads when it nears the screen, so a long range
// does not mount every editor at once.
export function ReviewAll({
  workspaceId,
  root,
  range,
  changes,
  selected,
  askedAt,
  view,
  refresh,
  columnRef,
  columnProps,
}: Props): ReactElement {
  return (
    <div data-pane-ade-slot="review-all" ref={columnRef} {...columnProps}>
      {changes.map((change) => (
        <ReviewSection
          key={change.path}
          workspaceId={workspaceId}
          root={root}
          range={range}
          change={change}
          reveal={change.path === selected ? String(askedAt ?? 0) : undefined}
          view={view}
          refresh={refresh}
        />
      ))}
    </div>
  );
}
