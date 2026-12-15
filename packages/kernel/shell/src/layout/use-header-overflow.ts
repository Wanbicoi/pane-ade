import { type RefObject, useLayoutEffect } from "react";

// The title always keeps this much width before the buttons give way to the menu.
const MIN_TITLE_WIDTH = 96;

// A collapsed header expands only with this much spare room. The band keeps a boundary from
// flipping the mode back and forth as the pane's width moves by a pixel or two.
const EXPAND_SPARE = 12;

// The room a row of inline actions has in its header: the header's content width, less the
// other children (not the title, which shrinks to whatever is left) and the gaps between them.
// The title is left out on purpose: its width changes with the row's state, so counting it would
// make the decision flip back and forth while the window is resized.
function roomForRow(header: HTMLElement, row: HTMLElement): number {
  const headerStyle = getComputedStyle(header);
  const padding = parseFloat(headerStyle.paddingLeft) + parseFloat(headerStyle.paddingRight);
  let used = 0;
  let others = 0;
  for (const child of Array.from(header.children)) {
    // The row's own container (the phone's actions wrapper) counts as the row, not as another child.
    if (child.contains(row)) continue;
    others += 1;
    if (child.matches('[data-pane-ade-slot="pane-title"]')) continue;
    const style = getComputedStyle(child);
    used +=
      child.getBoundingClientRect().width +
      parseFloat(style.marginLeft) +
      parseFloat(style.marginRight);
  }
  // A row sits between its neighbours, so there is one gap per other child.
  const gap = (parseFloat(headerStyle.columnGap) || 0) * others;
  return header.clientWidth - padding - used - gap - MIN_TITLE_WIDTH;
}

// Marks the row with `data-overflow` when its inline buttons no longer fit beside the rest of
// the header. The row's own size is read with the mark removed, so the test measures the inline
// buttons whether or not they are showing. The header's size is the only trigger: the row's
// own size changes with the mark, so observing it would loop.
// It runs after every render, so a change in the buttons or the title is measured too. The
// observer is rebuilt with it, which is cheap, and no dependency list can change size.
// The desktop pane header and the phone's mobile header both hold the row.
const HEADER_SELECTOR = '[data-pane-ade-slot="pane-header"], [data-pane-ade-slot="mobile-header"]';

export function useHeaderOverflow(rowRef: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const row = rowRef.current ?? undefined;
    const header = row?.closest<HTMLElement>(HEADER_SELECTOR) ?? undefined;
    if (row === undefined || header === undefined) return;
    const measure = (): void => {
      // A collapsed row expands only once it has spare room, so the mode holds at the boundary.
      const wasCollapsed = row.hasAttribute("data-overflow");
      row.removeAttribute("data-overflow");
      const natural = row.offsetWidth;
      const room = roomForRow(header, row);
      const collapse = wasCollapsed ? room < natural + EXPAND_SPARE : natural > room;
      if (collapse) row.setAttribute("data-overflow", "");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  });
}
