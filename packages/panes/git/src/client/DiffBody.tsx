import type { ReactElement, Ref } from "react";
import type { DiffStatus } from "./useFileDiff.ts";

interface Props {
  status: DiffStatus;
  hostRef?: Ref<HTMLDivElement>;
}

// @unit git.diff-body Render one file's diff state as its message or merge-view host
export function DiffBody({ status, hostRef }: Props): ReactElement | null {
  if (status.kind === "idle") return null;
  if (status.kind === "loading") {
    return <p data-pane-ade-slot="empty-hint">loading…</p>;
  }
  if (status.kind === "error") {
    return (
      <p data-pane-ade-slot="error-message" role="alert">
        {status.message}
      </p>
    );
  }
  if (status.diff.status === "binary") {
    return <p data-pane-ade-slot="empty-hint">binary file — no text diff</p>;
  }
  if (status.diff.status === "too-large") {
    return <p data-pane-ade-slot="empty-hint">file too large — no diff</p>;
  }
  return <div data-pane-ade-slot="diff-host" ref={hostRef} />;
}
