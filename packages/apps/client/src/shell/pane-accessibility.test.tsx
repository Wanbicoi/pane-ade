import { beforeAll, describe, expect, test } from "bun:test";
import { PaneHost } from "@pane-ade/shell";
import { renderToStaticMarkup } from "react-dom/server";
import { withClient } from "../../css-hooks/shell.tsx";
import { boot, pane, seed } from "../../css-hooks/world.ts";

beforeAll(() => boot());

function render(type: string, config: unknown = {}): string {
  seed({ panes: [pane("p1", type, config)] });
  return renderToStaticMarkup(withClient(<PaneHost paneId="p1" />));
}

describe("pane accessibility", () => {
  test("the editor's file path input has a label and the save control has a name", () => {
    const empty = render("editor");
    expect(empty).toContain("File path");
    expect(empty).toMatch(/<label[^>]*for="([^"]+)"/);

    const open = render("editor", { path: "/tmp/notes.ts" });
    expect(open).toContain('aria-label="Save file"');
  });

  test("media path inputs have labels and media actions have names", () => {
    for (const type of ["image", "video"]) {
      expect(render(type)).toContain("Media file path");
    }
    const image = render("image", { path: "/tmp/picture.png" });
    expect(image).toContain('aria-label="Zoom in"');
    expect(image).toContain('aria-label="Zoom out"');
    expect(image).toContain('aria-label="Actual size"');
    expect(image).toContain('aria-label="Reload image"');

    const video = render("video", { path: "/tmp/clip.mp4" });
    expect(video).toContain('aria-label="Reload video"');
  });

  test("web actions have names", () => {
    const html = render("web", { url: "https://example.com" });
    expect(html).toContain('aria-label="Reload page"');
    expect(html).toContain('aria-label="Open in browser"');
  });

  test("explorer header actions have names", () => {
    const html = render("explorer");
    expect(html).toContain('aria-label="Refresh"');
    expect(html).toContain('aria-label="Changed files only"');
    expect(html).toContain('aria-label="Follow the editor file"');
    expect(html).toContain('aria-label="Show hidden files"');
  });
});
