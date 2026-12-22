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

describe("code block header", () => {
  test("copy puts the block's text on the clipboard", () => {
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string): Promise<void> => {
          written.push(text);
          return Promise.resolve();
        },
      },
    });
    setup("```\nconst a = 1;\n```");
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    expect(written).toEqual(["const a = 1;\n"]);
  });

  test("the collapse toggle hides the code and previews its first line in the header", () => {
    setup("```\nconst a = 1;\n```");
    const block = document.querySelector('[data-pane-ade-slot="markdown-code"]');
    expect(block?.getAttribute("data-collapsed")).toBe("false");
    const toggle = screen.getByRole("button", { name: "Collapse code" });
    fireEvent.click(toggle);
    expect(block?.getAttribute("data-collapsed")).toBe("true");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    const preview = document.querySelector('[data-pane-ade-slot="markdown-code-preview"]');
    expect(preview?.textContent).toBe("const a = 1;");
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });
});
