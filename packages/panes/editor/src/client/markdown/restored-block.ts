import { usePaneView } from "@pane-ade/ui";
import { type RefObject, useEffect, useRef, useState } from "react";

const RESTORED_SLOT = "editor-restored-line";
// NOTE: The same window as the kernel's restore flash. It starts when the block is shown, not
// when the landing is stamped: a preview loads its file after the stamp, and that wait can be
// longer than the window.
const FLASH_MS = 1500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The line a landing (an open or a restore) put this preview on, when it is this file's. */
function landedLine(raw: unknown, path: string | null): number | null {
  if (!isRecord(raw) || path === null || raw.path !== path) return null;
  return typeof raw.line === "number" ? raw.line : null;
}

// @unit editor.markdown-block-for-line Pick the block a source line falls in
// The block is the last one that starts at or before the line; a line above every block
// (or none to pick from) picks nothing.
/** @public Exercised by the tests. */
export function blockForLine(startLines: readonly number[], line: number): number | null {
  let found: number | null = null;
  for (let index = 0; index < startLines.length; index++) {
    if ((startLines[index] ?? Number.POSITIVE_INFINITY) <= line) found = index;
  }
  return found;
}

// @unit editor.markdown-restored-block Scroll to the block a landing put the preview on, and flash it
// A landing stamps the pane view with the line and `restoredAt`. The preview finds the block
// for that line, centres it and marks it with the restore slot while the flash lasts. A stamp
// already seen, or one for another file, does nothing.
export function useRestoredBlock(
  paneId: string,
  path: string | null,
  body: RefObject<HTMLElement | null>,
  ready: boolean,
): void {
  const view = usePaneView(paneId);
  const restoredAt = view?.restoredAt;
  const line = landedLine(view?.view, path);
  const seen = useRef<number | undefined>(undefined);
  // A new object per landing, so a repeat landing on the same block flashes it again.
  const [landing, setLanding] = useState<{ block: HTMLElement } | null>(null);
  const [flashing, setFlashing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    const host = body.current;
    if (!host || !ready || restoredAt === undefined || line === null) return;
    if (seen.current === restoredAt) return;
    seen.current = restoredAt;
    const blocks = [...host.querySelectorAll<HTMLElement>("[data-source-line]")];
    const index = blockForLine(
      blocks.map((block) => Number(block.dataset.sourceLine)),
      line,
    );
    const block = index === null ? undefined : blocks[index];
    block?.scrollIntoView({ block: "center" });
    setLanding(block ? { block } : null);
    // A new landing restarts the window, so the flash ends a full window after the block shows.
    clearTimeout(timer.current);
    setFlashing(block !== undefined);
    if (block !== undefined) timer.current = setTimeout(() => setFlashing(false), FLASH_MS);
  }, [body, line, ready, restoredAt]);

  // The mark lasts while the flash does; its cleanup takes it off the block it was on.
  useEffect(() => {
    if (!landing || !flashing) return;
    const block = landing.block;
    block.setAttribute("data-pane-ade-slot", RESTORED_SLOT);
    return () => block.removeAttribute("data-pane-ade-slot");
  }, [flashing, landing]);
}
