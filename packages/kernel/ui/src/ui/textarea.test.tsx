import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { Textarea } from "./textarea.tsx";

afterEach(cleanup);

// happy-dom lays nothing out, so each line of text is a fixed 20px of scrollHeight.
const LINE = 20;
Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
  configurable: true,
  get(this: HTMLTextAreaElement) {
    return Math.max(1, this.value.split("\n").length) * LINE;
  },
});

const lines = (count: number) => Array.from({ length: count }, (_, at) => `line ${at}`).join("\n");

function box(): HTMLTextAreaElement {
  return screen.getByRole("textbox");
}

describe("Textarea", () => {
  test("is a textarea in the input slot and forwards its ref and props", () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(<Textarea ref={ref} aria-label="Note" placeholder="Write" rows={3} />);
    expect(box().tagName).toBe("TEXTAREA");
    expect(box().getAttribute("data-pane-ade-slot")).toBe("input");
    expect(box().getAttribute("placeholder")).toBe("Write");
    expect(box().getAttribute("rows")).toBe("3");
    expect(ref.current).toBe(box());
  });

  test("a caller may take over the slot, as with Input", () => {
    render(<Textarea aria-label="Note" data-pane-ade-slot="note" />);
    expect(box().getAttribute("data-pane-ade-slot")).toBe("note");
  });

  test("does not touch its height without autoGrow", () => {
    render(<Textarea aria-label="Note" defaultValue={lines(5)} />);
    expect(box().style.height).toBe("");
  });

  test("autoGrow sizes a controlled box to its text and follows it", () => {
    const view = render(
      <Textarea aria-label="Note" autoGrow value={lines(2)} onChange={() => {}} />,
    );
    expect(box().style.height).toBe(`${2 * LINE}px`);
    view.rerender(<Textarea aria-label="Note" autoGrow value={lines(4)} onChange={() => {}} />);
    expect(box().style.height).toBe(`${4 * LINE}px`);
  });

  test("autoGrow follows typing in an uncontrolled box", () => {
    render(<Textarea aria-label="Note" autoGrow />);
    fireEvent.input(box(), { target: { value: lines(3) } });
    expect(box().style.height).toBe(`${3 * LINE}px`);
  });

  test("maxRows caps the height and the box scrolls past it", () => {
    render(
      <Textarea
        aria-label="Note"
        autoGrow
        maxRows={10}
        style={{ lineHeight: `${LINE}px` }}
        defaultValue={lines(25)}
      />,
    );
    expect(box().style.height).toBe(`${10 * LINE}px`);
    expect(box().style.overflowY).toBe("auto");
  });

  test("calls the caller's onInput as well", () => {
    let seen = 0;
    render(<Textarea aria-label="Note" autoGrow onInput={() => (seen += 1)} />);
    fireEvent.input(box(), { target: { value: "a" } });
    expect(seen).toBe(1);
  });
});
