import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { Button, clientState, seedClientState } from "@pane-ade/ui";
import { ClientProvider, type LayoutNode } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { z } from "zod";
import { ArrangeGuide } from "./ArrangeGuide.tsx";
import { LayoutView } from "./LayoutView.tsx";

afterEach(() => {
  cleanup();
  clientState().setArrangeMode("off");
});

const pane = (id: string): Pane => ({
  id,
  surfaceId: "w1",
  type: "probe",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
});

const manifest: ClientManifest = {
  id: "probe",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: { probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) } },
  views: {
    probe: {
      icon: "message-square",
      title: () => "probe",
      View: ({ pane: { id } }) => <Button>{`body-${id}`}</Button>,
    },
  },
};

const solo = (id: string): LayoutNode => ({ type: "stack", tabs: [{ pane: id }], active: id });

// a beside a group that holds a split of b over c; a second tab sits with a
const root: LayoutNode = {
  type: "split",
  dir: "horizontal",
  children: [
    { type: "stack", tabs: [{ pane: "a" }, { pane: "d" }], active: "a" },
    {
      type: "stack",
      tabs: [
        {
          id: "tabs_g",
          layout: { type: "split", dir: "vertical", children: [solo("b"), solo("c")] },
        },
      ],
      active: "tabs_g",
    },
  ],
};

function show(mode: "drag" | "explicit") {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([manifest], { trpc: trpc.client });
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "w",
        host: "local",
        icon: "folder-open",
        path: "/w",
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeWorkspaceId: "w1",
    panes: ["a", "b", "c", "d"].map(pane),
    surfaces: { w1: { id: "w1", kind: "workspace", root } },
    arrangeMode: mode,
  });
  const view = render(
    <ClientProvider runtime={runtime}>
      <LayoutView node={root} />
      <ArrangeGuide />
    </ClientProvider>,
  );
  const guide = () => view.container.querySelector('[data-pane-ade-slot="arrange-guide"]');
  return { trpc, view, guide };
}

describe("the arrange guide", () => {
  test("draws nothing while arrange is off", () => {
    const { guide } = show("explicit");
    act(() => clientState().setArrangeMode("off"));
    expect(guide()).toBeNull();
  });

  test("shows a strip on every group, even a one-tab group, with the group's buttons", () => {
    const { guide } = show("drag");
    const strips = guide()?.querySelectorAll('[data-pane-ade-slot="arrange-strip"]') ?? [];
    // the multi-tab group, the group around the split, and its two one-tab stacks
    expect(strips.length).toBe(4);
    const first = strips[0];
    expect(first?.querySelector('[aria-label="Drag the whole tab group"]')).not.toBeNull();
    expect(first?.querySelector('[aria-label="Tab strip position"]')).not.toBeNull();
    expect(first?.querySelector('[aria-label="Close tab group"]')).not.toBeNull();
  });

  test("the pane header carries the app's buttons except moving to a floating window", () => {
    const { guide } = show("drag");
    const header = guide()?.querySelector('[data-pane-ade-slot="arrange-header"]');
    const names = [...(header?.querySelectorAll("button") ?? [])].map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(names).toEqual([
      "Duplicate as tab",
      "Split down",
      "Split right",
      "Maximize pane",
      expect.stringMatching(/^Close /),
    ]);
    expect(guide()?.textContent).not.toContain("floating window");
  });

  test("every zone carries the drop it stands for, and the ring of a layout tab names it", () => {
    const { guide } = show("drag");
    const zones = [...(guide()?.querySelectorAll<HTMLElement>("[data-arrange-zone]") ?? [])];
    const drops = zones.map((zone) => [
      zone.dataset.kind,
      zone.dataset.targetPane,
      zone.dataset.targetZone,
      zone.dataset.targetTab,
    ]);
    // the content ring of the layout tab lands in its own split
    expect(drops).toContainEqual(["content", "b", "in-left", "tabs_g"]);
    // the gutter beside the group around the split names the layout tab, and lands beside the group
    expect(drops).toContainEqual(["gutter", "b", "top", "tabs_g"]);
    // the slot between the two top-level groups lands beside the first
    expect(drops).toContainEqual(["slot", "a", "right", undefined]);
    // the middle and inner ring of the two-tab group
    expect(drops).toContainEqual(["center", "a", "in-center", undefined]);
  });

  test("Escape leaves the explicit mode", () => {
    show("explicit");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(clientState().arrangeMode).toBe("off");
  });

  test("the strip's end button closes every tab of the group, in the layout and in the guide", () => {
    const { trpc, view } = show("explicit");
    const closes = view.container.querySelectorAll<HTMLElement>('[aria-label="Close tab group"]');
    // the layout's own strip of the two-tab group, then the guide's
    const real = [...closes].find(
      (button) => !button.closest('[data-pane-ade-slot="arrange-guide"]'),
    );
    fireEvent.click(real as HTMLElement);
    expect(trpc.sent.filter((call) => call.path === "pane.close").map((c) => c.input)).toEqual([
      expect.objectContaining({ paneId: "a" }),
      expect.objectContaining({ paneId: "d" }),
    ]);
  });
});
