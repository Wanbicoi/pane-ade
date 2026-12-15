import { type RefObject, useEffect } from "react";

const TEXT_TARGETS = "input, textarea, select, [contenteditable]";

/**
 * Typing in a focused pane goes to the message box, so the user never has to aim at it.
 * Two ways in:
 * - The pane becomes the focused one (a click on its header, a shell command) while the
 *   keyboard is still elsewhere: the message box takes the keyboard.
 * - A printable key pressed on the pane's host or on a control inside it, outside a text
 *   field: focus moves to the box during the keydown, so the browser types the key into it.
 * The shell focuses the pane's host element, which wraps the pane, so the listener sits on
 * the host. Space is left alone: it presses a focused button and scrolls the transcript.
 */
export function useTypeIntoComposer({
  body,
  composer,
  active,
  focused,
}: {
  body: RefObject<HTMLElement | null>;
  composer: RefObject<HTMLTextAreaElement | null>;
  active: boolean;
  focused: boolean;
}): void {
  useEffect(() => {
    const pane = body.current;
    if (active && focused && pane && !pane.contains(document.activeElement)) {
      composer.current?.focus();
    }
  }, [body, composer, active, focused]);

  useEffect(() => {
    const pane = body.current;
    const host = pane?.closest<HTMLElement>("[data-pane-host]") ?? pane;
    if (!active || !pane || !host) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const { target } = event;
      if (!(target instanceof Element) || !(target === host || pane.contains(target))) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
      if (event.key === " " || target.closest(TEXT_TARGETS)) return;
      composer.current?.focus();
    };
    host.addEventListener("keydown", onKeyDown);
    return () => host.removeEventListener("keydown", onKeyDown);
  }, [body, composer, active]);
}
