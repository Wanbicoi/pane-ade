import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest, PaneHeaderHook } from "@pane-ade/sdk/client";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { z } from "zod";
import { MobileHeader } from "./MobileHeader.tsx";

afterEach(cleanup);

function pane(id: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "probe",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function Body(): undefined {
  return undefined;
}

function manifest(paneHeader?: PaneHeaderHook): ClientManifest {
  return {
    id: "probe",
    version: "0.0.0",
    contract: CONTRACT_VERSION,
    panes: { probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) } },
    views: { probe: { icon: "message-square", title: () => "Probe pane", View: Body } },
    paneHeader: paneHeader ? { probe: paneHeader } : undefined,
  };
}

// A header hook that sets a title and one pane action, and records the action's picks.
function headerWith(picks: string[], title?: string): PaneHeaderHook {
  return () => ({
    title,
    actions: [
      {
        id: "refresh",
        label: "Refresh diff",
        icon: "refresh-cw",
        onSelect: () => picks.push("refresh"),
      },
    ],
  });
}

function showHeader(hook: PaneHeaderHook | undefined, layout?: Record<string, unknown>): void {
  const runtime = createTestRuntime([manifest(hook)]);
  const sections = layout === undefined ? {} : { layout };
  seedClientState({
    panes: [pane("m1")],
    config: { keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} }, sections },
  });
  render(
    <ClientProvider runtime={runtime}>
      <MobileHeader pane={pane("m1")} closable />
    </ClientProvider>,
  );
}

const collapsed = { paneHeader: { chromeButtons: "collapsed", paneButtons: "collapsed" } };

describe("the mobile header", () => {
  test("shows the title the pane's header sets", () => {
    showHeader(headerWith([], "main.ts diff"));
    expect(screen.getByText("main.ts diff")).toBeDefined();
  });

  test("falls back to the pane type's title when the header sets none", () => {
    showHeader(undefined);
    expect(screen.getByText("Probe pane")).toBeDefined();
  });

  test("shows the chrome buttons inline by default, with the desktop names", () => {
    showHeader(undefined);
    expect(screen.getByRole("button", { name: "Duplicate as tab" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Close Probe pane" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Split right" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Split down" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Maximize pane" })).toBeNull();
  });

  test("keeps the ... menu for a narrow header, with every action in it", async () => {
    showHeader(headerWith([]));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Pane menu" }));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toContain("Refresh diff");
    expect(items).toContain("Close Probe pane");
  });

  test("collapsed, puts every group in one menu: close first, then the pane's own actions", async () => {
    const picks: string[] = [];
    showHeader(headerWith(picks), collapsed);
    expect(screen.queryByRole("button", { name: "Close Probe pane" })).toBeNull();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Pane menu" }));

    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toEqual(["Close Probe pane", "Duplicate as tab", "Refresh diff"]);
    expect(screen.getByRole("separator")).toBeDefined();

    await user.click(screen.getByRole("menuitem", { name: "Refresh diff" }));
    expect(picks).toEqual(["refresh"]);
  });

  test("keeps a group that is always visible inline, and the menu still lists every action", async () => {
    const picks: string[] = [];
    showHeader(headerWith(picks), {
      paneHeader: { chromeButtons: "collapsed", paneButtons: "always-visible" },
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Refresh diff" }));
    expect(picks).toEqual(["refresh"]);

    await user.click(screen.getByRole("button", { name: "Pane menu" }));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toContain("Refresh diff");
    expect(items).toContain("Close Probe pane");
  });
});
