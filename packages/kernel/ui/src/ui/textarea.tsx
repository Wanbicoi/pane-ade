import {
  type ComponentProps,
  type ReactElement,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { fitHeight, lineHeightOf } from "./textarea-fit.ts";

interface TextareaProps extends ComponentProps<"textarea"> {
  /** The box grows with its text, so it never scrolls until `maxRows`. */
  autoGrow?: boolean;
  /** With `autoGrow`: the most lines it shows; past that it scrolls. No ceiling when omitted. */
  maxRows?: number;
}

// A computed length that is not in px (or not laid out) counts as none.
const pixels = (length: string): number => Number.parseFloat(length) || 0;

function fit(node: HTMLTextAreaElement, maxRows: number | undefined): void {
  node.style.height = "auto";
  const style = getComputedStyle(node);
  node.style.height = `${fitHeight({
    scrollHeight: node.scrollHeight,
    border: node.offsetHeight - node.clientHeight,
    padding: pixels(style.paddingTop) + pixels(style.paddingBottom),
    lineHeight: lineHeightOf(style),
    borderBox: style.boxSizing === "border-box",
    maxRows,
  })}px`;
  node.style.overflowY = "auto";
}

// @unit ui.textarea Headless multi-line text box that can grow with its text
// Renders a textarea in the `input` slot, so every theme styles it like Input, and it has no
// resize handle. `autoGrow` sizes it to its text and `maxRows` is the ceiling before it scrolls.
// Give it an accessible name with aria-label or a label element (RC-31).
export function Textarea({
  autoGrow,
  maxRows,
  ref,
  onInput,
  value,
  ...props
}: TextareaProps): ReactElement {
  const own = useRef<HTMLTextAreaElement | null>(null);
  // RC-12: a stable identity keeps the forwarded ref from detaching and reattaching each render.
  const setRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      own.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  // The text is what changes the height; a rows or ceiling change refits it as well.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `value` is read through the DOM
  useLayoutEffect(() => {
    if (autoGrow && own.current) fit(own.current, maxRows);
  }, [autoGrow, maxRows, value, props.rows]);
  return (
    <textarea
      data-pane-ade-slot="input"
      {...props}
      ref={setRef}
      value={value}
      onInput={(event) => {
        // An uncontrolled box has no `value` to watch, so typing refits it directly.
        if (autoGrow) fit(event.currentTarget, maxRows);
        onInput?.(event);
      }}
    />
  );
}
