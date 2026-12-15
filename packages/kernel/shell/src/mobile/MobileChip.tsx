import type { ReactElement, ReactNode } from "react";

const UNRANKED = 1000;

interface Props {
  title: string;
  /** The status the pane reports; the theme colours the chip by it. */
  state: string;
  badge?: ReactNode;
  /** Where the chip sits among its siblings: the lowest first. */
  priority?: number;
  /** A second line naming who reports the status; none leaves the line out. */
  label?: string;
  /** A last line of what the pane is doing; none leaves the line out. */
  detail?: string;
  active: boolean;
  onShow: () => void;
}

// @unit client.mobile-chip Render one status chip: the pane's badge and title, coloured by its state
// A chip has a fixed width and up to three lines: title, label, detail, each
// cut off with an ellipsis. Tapping it shows that pane. `data-state` carries the reported state and
// `aria-current` marks the pane on screen. `priority` orders the chip in
// the strip (flex order), so the most urgent pane leads without the strip
// reading every pane's status.
export function MobileChip({
  title,
  state,
  badge,
  priority,
  label,
  detail,
  active,
  onShow,
}: Props): ReactElement {
  return (
    <button
      type="button"
      data-pane-ade-slot="mobile-chip"
      data-state={state}
      aria-current={active || undefined}
      style={{ order: priority ?? UNRANKED }}
      aria-label={`${title}: ${state}`}
      onClick={onShow}
    >
      {badge}
      <span data-pane-ade-slot="mobile-chip-text">
        <span data-pane-ade-slot="mobile-chip-title">{title}</span>
        {label !== undefined && label !== "" && (
          <span data-pane-ade-slot="mobile-chip-label">{label}</span>
        )}
        {detail !== undefined && detail !== "" && (
          <span data-pane-ade-slot="mobile-chip-detail">{detail}</span>
        )}
      </span>
    </button>
  );
}
