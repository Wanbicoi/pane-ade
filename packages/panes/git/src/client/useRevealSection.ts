import { type RefObject, useEffect } from "react";

const SETTLE_MS = 1500;

const TAKE_OVER = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

// @unit git.use-reveal-section Scroll a section to the top and keep it there while the layout settles
// Sections above the target load their diffs and grow as the jump lands, which
// would push the target away again. So for a moment after the jump, any resize
// in the column re-aligns the section, until the user scrolls or the time is up.
// `reveal` names the request: undefined while the section is not the one asked for,
// and a new value jumps again, even when the file is the one already shown.
export function useRevealSection(
  ref: RefObject<HTMLElement | null>,
  reveal: string | undefined,
): void {
  useEffect(() => {
    const section = ref.current;
    const column = section?.closest<HTMLElement>('[data-pane-ade-slot="review-all"]');
    if (reveal === undefined || !section || !column) return undefined;

    const align = (): void => section.scrollIntoView({ block: "start" });
    align();
    if (typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(align);
    for (const child of column.children) observer.observe(child);
    const stop = (): void => {
      observer.disconnect();
      clearTimeout(timer);
      for (const type of TAKE_OVER) column.removeEventListener(type, stop);
    };
    const timer = setTimeout(stop, SETTLE_MS);
    for (const type of TAKE_OVER) column.addEventListener(type, stop, { once: true });
    return stop;
  }, [ref, reveal]);
}
