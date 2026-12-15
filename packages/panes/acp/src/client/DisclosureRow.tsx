import { Icon } from "@pane-ade/ui";
import type { ReactElement, ReactNode } from "react";

interface Props {
  /** The entry this row shows, so a selection that covers it can cite it. */
  entryId: string;
  /** The row's icon: the kind of the tool call, or the subagent's, or the thinking one. */
  icon: string;
  /** The text the reader sees on the line. */
  title: string;
  /** The name read out for the row, such as `read: Cargo.toml, completed`. */
  label: string;
  /** The status the theme styles, as `completed`, `failed` or `in_progress`. */
  status?: string;
  /** A short mark on the line, such as an edit's added and removed lines. */
  stat?: string;
  /** An icon right after the title, saying what the row's message is, such as a send. */
  titleIcon?: { name: string; label: string };
  /** Shows the spinner while the row's work is still going on. */
  running: boolean;
  /** Shows the failure mark. */
  failed: boolean;
  open: boolean;
  onToggle(): void;
  /** What the row opens to. */
  children: ReactNode;
}

// @unit acp.disclosure-row One row of a block: a line that opens to what it holds
// The one row style for tool calls, subagents and thinking: the same icon, title, stat and marks,
// the same opening body. A row's work shows a spinner while it runs and a mark when it failed.
export function DisclosureRow({
  entryId,
  icon,
  title,
  label,
  status,
  stat,
  titleIcon,
  running,
  failed,
  open,
  onToggle,
  children,
}: Props): ReactElement {
  return (
    // The id lets a selection that covers this row cite it.
    <li data-entry-id={entryId}>
      <button
        type="button"
        data-pane-ade-slot="acp-activity-row"
        {...(status === undefined ? {} : { "data-status": status })}
        aria-expanded={open}
        aria-label={label}
        onClick={onToggle}
      >
        <Icon name={icon} />
        <span>{title}</span>
        {titleIcon === undefined ? null : (
          <Icon name={titleIcon.name} aria-label={titleIcon.label} />
        )}
        {stat === undefined ? null : <span data-pane-ade-slot="acp-activity-stat">{stat}</span>}
        {running && <Icon name="loader-circle" />}
        {failed && <Icon name="circle-alert" />}
      </button>
      {open && <div data-pane-ade-slot="acp-activity-body">{children}</div>}
    </li>
  );
}
