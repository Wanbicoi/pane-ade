import { beforeAll, describe, expect, test } from "bun:test";
import { MobilePreviewPane, MobileShell } from "@pane-ade/shell";
import { seedClientState } from "@pane-ade/ui";
import { stackOf } from "@pane-ade/ui/host";
import { renderToStaticMarkup } from "react-dom/server";
import { withClient } from "../../css-hooks/shell.tsx";
import { boot, mobileHistory, pane, seed, type World } from "../../css-hooks/world.ts";

function render(world: World): string {
  seed({ shellMode: "mobile", ...world });
  return renderToStaticMarkup(withClient(<MobileShell />));
}

function slotAttrs(html: string, slot: string): string[] {
  return [...html.matchAll(new RegExp(`data-pane-ade-slot="${slot}"([^>]*)>`, "g"))].map(
    (match) => match[1] ?? "",
  );
}

beforeAll(() => boot());

describe("MobileShell", () => {
  test("shows the pane its history points at", () => {
    const html = render({
      panes: [pane("m1", "workspaces"), pane("m2", "workspaces")],
      mobile: mobileHistory("m2", "m1"),
    });
    expect(html).toContain('data-pane-host="m1"');
    expect(html).not.toContain('data-pane-host="m2"');
    expect(html).not.toContain('data-pane-ade-slot="mobile-tab"');
  });

  test("draws the bar's mobile region as one row under the pane", () => {
    const html = render({ panes: [pane("m1", "workspaces")], mobile: mobileHistory("m1") });
    expect(slotAttrs(html, "mobile-bar")).toHaveLength(1);
    expect(slotAttrs(html, "topbar-region")).toEqual([
      ' data-region="left"',
      ' data-region="center"',
      ' data-region="right"',
    ]);
    expect(html.indexOf('data-pane-host="m1"')).toBeLessThan(html.indexOf("mobile-bar"));
    expect(html).not.toContain('data-pane-ade-slot="mobile-dock"');
    expect(html).not.toContain('data-pane-ade-slot="mobile-chips"');
  });

  test("composes the row from the mobile commands, the agent dots and the palette", () => {
    const html = render({ panes: [pane("m1", "workspaces")], mobile: mobileHistory("m1") });
    const entries = [...html.matchAll(/data-entry="([^"]+)"/g)].map((match) => match[1]);
    expect(entries).toEqual([
      "mobile.back",
      "mobile.forward",
      "agents.dots",
      "mobile.allPanes",
      "search.open",
    ]);
  });

  test("offers to close a pane of the workspace, not a dock pane", () => {
    const own = render({ panes: [pane("m1", "workspaces")], mobile: mobileHistory("m1") });
    expect(own).toContain('aria-label="Close workspaces"');
    const docked = render({ surfacePanes: [pane("d", "workspaces")], mobile: mobileHistory("d") });
    expect(docked).toContain('data-pane-host="d"');
    expect(docked).not.toContain('aria-label="Close workspaces"');
  });

  test("offers to close a pane of a float, not a pane whose surface is unknown", () => {
    const floated = render({
      floats: [{ id: "f_1", root: stackOf("fl"), panes: [pane("fl", "workspaces")] }],
      mobile: mobileHistory("fl"),
    });
    expect(floated).toContain('aria-label="Close workspaces"');
    seed({ shellMode: "mobile", mobile: mobileHistory("ghost") });
    seedClientState({ surfacePanes: [{ ...pane("ghost", "workspaces"), surfaceId: "nowhere" }] });
    const lost = renderToStaticMarkup(withClient(<MobileShell />));
    expect(lost).toContain('data-pane-host="ghost"');
    expect(lost).not.toContain('aria-label="Close workspaces"');
  });

  test("puts the pane's buttons in a header row above the pane", () => {
    const html = render({ panes: [pane("m1", "workspaces")], mobile: mobileHistory("m1") });
    expect(slotAttrs(html, "mobile-header")).toHaveLength(1);
    expect(html.indexOf("mobile-header")).toBeLessThan(html.indexOf('data-pane-host="m1"'));
    expect(html.indexOf('aria-label="Close workspaces"')).toBeLessThan(html.indexOf("mobile-bar"));
    expect(html).toContain('aria-label="Duplicate as tab"');
    const docked = render({ surfacePanes: [pane("d", "workspaces")], mobile: mobileHistory("d") });
    expect(docked).toContain('aria-label="Duplicate as tab"');
  });

  test("warns above a pane type that has not declared it works at phone width", () => {
    const html = render({ panes: [pane("m1", "gone")], mobile: mobileHistory("m1") });
    expect(slotAttrs(html, "mobile-notice")).toHaveLength(1);
    expect(html).toContain('aria-label="Dismiss the notice"');
  });

  test("shows the empty state before any pane was chosen", () => {
    const html = render({});
    expect(slotAttrs(html, "mobile-empty")).toHaveLength(1);
  });
});

describe("MobilePreviewPane", () => {
  test("renders the workspace's shared mobile view", () => {
    seed({
      panes: [pane("pv", "mobile-preview"), pane("m1", "workspaces"), pane("m2", "workspaces")],
      mobile: mobileHistory("m1"),
    });
    const html = renderToStaticMarkup(
      withClient(<MobilePreviewPane pane={pane("pv", "mobile-preview")} />),
    );
    expect(html).toContain('data-pane-host="m1"');
    expect(html).not.toContain('data-pane-host="m2"');
  });
});
