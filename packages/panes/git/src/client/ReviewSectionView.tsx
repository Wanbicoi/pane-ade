import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement, ReactNode, Ref } from "react";
import type { GitChange } from "../shared/index.ts";
import { STATUS_LETTER } from "./status-letter.ts";
import type { PatchStatus } from "./usePatch.ts";

interface Props {
  change: GitChange;
  selected: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** The file's patch; `idle` while it has not been asked for yet. */
  status: PatchStatus;
  /** Set when the diff is too long to show unasked: how many lines changed. */
  largeLines: number | null;
  onShowLarge: () => void;
  /** The file's changed hunks, once there are some to draw. */
  patch: ReactNode;
  sectionRef?: Ref<HTMLElement>;
}

interface BodyProps {
  status: PatchStatus;
  largeLines: number | null;
  onShowLarge: () => void;
  patch: ReactNode;
}

function SectionBody({ status, largeLines, onShowLarge, patch }: BodyProps): ReactElement {
  if (largeLines !== null) {
    return (
      <div data-pane-ade-slot="empty-hint">
        large diff, about {largeLines} changed lines{" "}
        <Button variant="outline" size="xs" onClick={onShowLarge}>
          Show diff
        </Button>
      </div>
    );
  }
  // NOTE: A section that has not been asked to load yet reads as loading, which keeps it tall enough to be seen.
  if (status.kind === "idle" || status.kind === "loading") {
    return <p data-pane-ade-slot="empty-hint">loading…</p>;
  }
  if (status.kind === "error") {
    return (
      <p data-pane-ade-slot="error-message" role="alert">
        {status.message}
      </p>
    );
  }
  if (status.patch.status === "binary") {
    return <p data-pane-ade-slot="empty-hint">binary file — no text diff</p>;
  }
  if (status.patch.status === "too-large") {
    return <p data-pane-ade-slot="empty-hint">file too large — no diff</p>;
  }
  return <>{patch ?? <p data-pane-ade-slot="empty-hint">no changes to show</p>}</>;
}

// @unit git.review-section-view One file of an all-files review: a sticky header over its diff
// Presentational half of a section, split out so every state renders without
// the effects that load it. A collapsed section shows its header only, and a
// very long diff shows how long it is and waits to be asked for.
export function ReviewSectionView({
  change,
  selected,
  collapsed,
  onToggleCollapsed,
  status,
  largeLines,
  onShowLarge,
  patch,
  sectionRef,
}: Props): ReactElement {
  // NOTE: The name stays put and `aria-expanded` carries the state, so it is announced once.
  const label = `Fold ${change.path}`;
  return (
    <section
      ref={sectionRef}
      data-pane-ade-slot="review-section"
      aria-current={selected || undefined}
      aria-label={change.path}
    >
      <header data-pane-ade-slot="review-section-header">
        <Button
          variant="ghost"
          size="icon"
          title={label}
          aria-label={label}
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
        >
          <Icon name={collapsed ? "chevron-right" : "chevron-down"} />
        </Button>
        <span data-pane-ade-slot="review-status" data-status={change.status}>
          {STATUS_LETTER[change.status]}
        </span>
        <span data-pane-ade-slot="editor-path" title={change.path}>
          {change.path}
        </span>
      </header>
      {collapsed ? null : (
        <SectionBody
          status={status}
          largeLines={largeLines}
          onShowLarge={onShowLarge}
          patch={patch}
        />
      )}
    </section>
  );
}
