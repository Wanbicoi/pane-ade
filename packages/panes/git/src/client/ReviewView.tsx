import { Card, CardBody } from "@pane-ade/ui";
import type { ReactElement, ReactNode } from "react";
import type { GitChange } from "../shared/index.ts";

export type ReviewList =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; changes: GitChange[]; truncated: boolean };

interface Props {
  list: ReviewList;
  /** The column of every file's diff; shown once the list has files. */
  body: ReactNode;
}

interface MessageProps {
  list: ReviewList;
}

function Message({ list }: MessageProps): ReactElement | null {
  if (list.kind === "loading") return <p data-pane-ade-slot="empty-hint">loading…</p>;
  if (list.kind === "error") {
    return (
      <p data-pane-ade-slot="error-message" role="alert">
        {list.message}
      </p>
    );
  }
  if (list.changes.length === 0) {
    return <p data-pane-ade-slot="empty-hint">no changes in this range</p>;
  }
  return null;
}

// @unit git.review-view Render a review: the range, how many files it changes, and their diffs
// Presentational half of the review, split out so every state renders without
// the effects that load it.
export function ReviewView({ list, body }: Props): ReactElement {
  const count = list.kind === "ready" ? list.changes.length : null;
  const hasFiles = list.kind === "ready" && list.changes.length > 0;
  return (
    <Card>
      <CardBody>
        {count !== null ? (
          <p data-pane-ade-slot="diff-note">
            {count} {count === 1 ? "file" : "files"}
            {list.kind === "ready" && list.truncated ? "+" : ""}
          </p>
        ) : null}
        {hasFiles ? body : <Message list={list} />}
      </CardBody>
    </Card>
  );
}
