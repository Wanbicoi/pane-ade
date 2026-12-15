import type { HighlightRun } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { useEffect, useRef } from "react";
import type { PreviewModel } from "./usePreview.ts";

interface SearchPreviewViewProps {
  model: PreviewModel;
}

const HINTS = {
  none: "no preview",
  loading: "loading…",
  error: "preview unavailable",
  binary: "binary file",
} as const;

// @unit client.search-preview-view Render the lines around the match, or why there are none
export function SearchPreviewView({ model }: SearchPreviewViewProps): ReactElement {
  const markedRef = useRef<HTMLDivElement>(null);
  const marked = model.status === "ready" ? model.marked : undefined;

  // @unit client.search-scroll-preview-match Keep the matched line in view
  useEffect(() => {
    if (marked !== undefined) markedRef.current?.scrollIntoView({ block: "center" });
  }, [marked]);

  return (
    <div data-pane-ade-slot="search-preview" data-status={model.status}>
      {model.status === "ready" ? (
        model.lines.map((line) => (
          <div
            key={line.number}
            data-pane-ade-slot="search-preview-line"
            data-marked={line.number === model.marked}
            aria-current={line.number === model.marked ? "location" : undefined}
            ref={line.number === model.marked ? markedRef : undefined}
          >
            <span data-pane-ade-slot="search-preview-number">{line.number}</span>
            <span data-pane-ade-slot="search-preview-text">
              {line.runs
                ? withOffsets(line.runs).map(({ run, at }) =>
                    run.token ? (
                      <span
                        key={at}
                        data-pane-ade-slot="search-preview-token"
                        data-token={run.token}
                      >
                        {run.text}
                      </span>
                    ) : (
                      run.text
                    ),
                  )
                : line.text}
            </span>
          </div>
        ))
      ) : (
        <p data-pane-ade-slot="empty-hint">{HINTS[model.status]}</p>
      )}
    </div>
  );
}

function withOffsets(runs: readonly HighlightRun[]): { run: HighlightRun; at: number }[] {
  let at = 0;
  return runs.map((run) => {
    const start = at;
    at += run.text.length;
    return { run, at: start };
  });
}
