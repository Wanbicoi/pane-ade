import { beforeAll, describe, expect, test } from "bun:test";
import { WorkspacesPane } from "@pane-ade/shell";
import { renderToStaticMarkup } from "react-dom/server";
import { withClient } from "../../css-hooks/shell.tsx";
import { boot, seed } from "../../css-hooks/world.ts";

let html = "";
let buttons: string[] = [];

beforeAll(() => {
  boot();
  seed({});
  html = renderToStaticMarkup(withClient(<WorkspacesPane />));
  buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((match) => match[0]);
});

describe("the workspaces pane", () => {
  test("a row is a real button, not a role=button div", () => {
    expect(html).not.toContain('role="button"');
    expect(buttons.some((button) => button.includes('data-pane-ade-slot="list-item-button"'))).toBe(
      true,
    );
  });

  test("no button nests another interactive control", () => {
    for (const button of buttons) {
      expect(button.match(/<button\b/g)?.length ?? 0).toBe(1);
    }
    expect(buttons.some((button) => button.includes('aria-label="Remove pane-ade"'))).toBe(true);
  });

  test("adding is one named button that picks a folder, with no path to type", () => {
    expect(html).not.toContain("<input");
    expect(html).toContain('data-pane-ade-slot="workspace-add"');
    expect(buttons.some((button) => button.includes("add workspace"))).toBe(true);
  });
});
