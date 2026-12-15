import { setPaneView } from "@pane-ade/ui";
import { type HTMLAttributes, type SyntheticEvent, useEffect, useRef } from "react";

const SECTION = '[data-pane-ade-slot="review-section"]';

/** The file whose section is the last to start at or above the column's top edge. */
function topPath(column: HTMLElement): string | undefined {
  const edge = column.getBoundingClientRect().top;
  let top: string | undefined;
  for (const section of column.querySelectorAll<HTMLElement>(SECTION)) {
    if (top !== undefined && section.getBoundingClientRect().top > edge) break;
    top = section.getAttribute("aria-label") ?? undefined;
  }
  return top;
}

interface Options {
  paneId: string;
  /** When a file was last asked for: a new value hands the scroll to the jump until the reader takes it back. */
  askedAt: number | undefined;
}

// @unit git.use-review-top Record which file the reader has scrolled the column to
// Written as the review's view state, so an explorer on the same range can follow it.
// Only the reader's own scrolling counts: the jump an explorer click asks for lands
// on its file while sections above load and grow, and reporting the files it passes
// would drag the explorer's highlight off the row that was clicked. Returns the
// listeners for the scrolling column.
export function useReviewTop({ paneId, askedAt }: Options): HTMLAttributes<HTMLDivElement> {
  // A file asked for belongs to its jump until the reader scrolls the column themself.
  const reading = useRef(askedAt === undefined);
  useEffect(() => {
    reading.current = askedAt === undefined;
  }, [askedAt]);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const takeOver = (): void => {
    reading.current = true;
  };
  const onScroll = (event: SyntheticEvent<HTMLDivElement>): void => {
    if (!reading.current || frame.current !== 0) return;
    const column = event.currentTarget;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const top = topPath(column);
      // @call ui.set-pane-view Record the file at the top of the column
      if (top !== undefined) setPaneView(paneId, { top });
    });
  };
  return {
    onScroll,
    onWheel: takeOver,
    onTouchStart: takeOver,
    onKeyDown: takeOver,
    onPointerDown: takeOver,
  };
}
