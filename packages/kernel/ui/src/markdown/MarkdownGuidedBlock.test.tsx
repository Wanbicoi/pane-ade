import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientProvider, createTestRuntime } from "../test-support.ts";
import { Markdown } from "./Markdown.tsx";

afterEach(cleanup);

function setup(content: string): void {
  render(
    <ClientProvider runtime={createTestRuntime([], {})}>
      <Markdown content={content} path={null} />
    </ClientProvider>,
  );
}

/** The element a selector finds; a missing one fails the test at once. */
function find(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no element for ${selector}`);
  return found;
}

describe("guide line collapse", () => {
  test("the guide of a section folds it, and a second press opens it", () => {
    setup("# Title\n\nbody text\n");
    const section = find('[data-pane-ade-slot="markdown-section"]');
    fireEvent.click(screen.getByRole("button", { name: "Fold this section" }));
    expect(section.getAttribute("data-folded")).toBe("true");
    expect(
      screen.getByRole("button", { name: "Open this section" }).getAttribute("aria-expanded"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Open this section" }));
    expect(section.getAttribute("data-folded")).toBe("false");
  });

  test("a folded section keeps its content in the document and its guide in reach", () => {
    setup("# Title\n\nbody text\n");
    fireEvent.click(screen.getByRole("button", { name: "Fold this section" }));
    expect(screen.getByText("body text")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open this section" })).toBeTruthy();
  });

  test("a nested list folds from its own guide", () => {
    setup("- outer\n  - inner one\n  - inner two\n");
    const nested = find("li > ul");
    fireEvent.click(find("li > ul > [data-pane-ade-slot='guide-line']"));
    expect(nested.getAttribute("data-folded")).toBe("true");
    expect(find("ul").getAttribute("data-folded")).toBe("false");
  });
});
