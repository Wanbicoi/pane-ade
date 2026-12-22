import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { reportError } from "../notifications.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Toggle } from "../ui/toggle.tsx";

interface Props extends ComponentProps<"pre"> {}

/** The text a rendered code fence holds, through the highlighter's spans. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return Children.toArray(node).map(textOf).join("");
}

/** The first non-blank line of the code, which a collapsed block shows in its header. */
function firstLine(text: string): string {
  return text.split("\n").find((line) => line.trim() !== "") ?? "";
}

// @unit ui.markdown-code-block Show a code block with a copy button and a collapse toggle
// The header row sits inside the block, above the code. Collapsing hides the code and shows its
// first line in the header, dimmed, so a long block folds to one row and can still be copied.
export function MarkdownCodeBlock({ children, ...props }: Props): ReactElement {
  const preRef = useRef<HTMLPreElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  const copy = (): void => {
    navigator.clipboard.writeText(preRef.current?.textContent ?? "").catch((error: unknown) => {
      reportError(error, { source: "ui.markdown-code-copy" });
    });
  };

  return (
    <div data-pane-ade-slot="markdown-code" data-collapsed={collapsed ? "true" : "false"}>
      <div data-pane-ade-slot="markdown-code-bar">
        <span data-pane-ade-slot="markdown-code-preview" aria-hidden>
          {firstLine(textOf(children))}
        </span>
        <Button size="icon" variant="ghost" aria-label="Copy code" onClick={copy}>
          <Icon name="copy" />
        </Button>
        <Toggle
          size="icon"
          variant="ghost"
          aria-label="Collapse code"
          pressed={collapsed}
          onPressedChange={setCollapsed}
        >
          <Icon name={collapsed ? "chevron-down" : "chevron-up"} />
        </Toggle>
      </div>
      <pre ref={preRef} {...props}>
        {children}
      </pre>
    </div>
  );
}
