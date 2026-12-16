import { describe, expect, test } from "bun:test";

// The viewer is a flex column that fills its pane, like the chat, so its transcript can scroll.
// jsdom has no layout, so this checks the stylesheet rule itself.
const css = await Bun.file(new URL("./index.css", import.meta.url)).text();

function blockFor(selector: string): string | undefined {
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(pattern)) {
    const [, selectors = "", body = ""] = match;
    const list = selectors.split(",").map((part) => part.trim());
    if (list.includes(selector)) return body;
  }
  return undefined;
}

describe("the subagent viewer's layout", () => {
  test("the viewer root is a column that fills its pane, like the chat", () => {
    const body = blockFor('[data-pane-ade-slot="acp-subagent-pane"]');
    expect(body).toBeDefined();
    expect(body).toMatch(/display:\s*flex/);
    expect(body).toMatch(/flex-direction:\s*column/);
    expect(body).toMatch(/min-height:\s*0/);
  });
});
