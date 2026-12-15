import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { Button, seedClientState } from "@pane-ade/ui";
import { ClientProvider, type LayoutNode } from "@pane-ade/ui/host";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import { z } from "zod";
import { LayoutView } from "./LayoutView.tsx";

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

const manifest: ClientManifest = {
  id: "probe",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: { probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) } },
  views: {
    probe: {
      icon: "message-square",
      title: () => "probe",
      View: ({ pane: { id } }) => <Button>{id}</Button>,
    },
  },
};

// Two stacks side by side: the left one holds `leftTabs`, the right one `right`.
const twoStacks = (leftTabs: string[]): LayoutNode => ({
  type: "split",
  dir: "horizontal",
  children: [
    { type: "stack", tabs: leftTabs.map((id) => ({ pane: id })), active: leftTabs[0] as string },
    { type: "stack", tabs: [{ pane: "right" }], active: "right" },
  ],
});

describe("the split layout keeps its panels when a stack changes its tabs", () => {
  test("duplicate as tab and closing that tab leave the split's left pane mounted", () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({ panes: [pane("left"), pane("dup"), pane("right")] });
    const wrap = (node: LayoutNode) => (
      <ClientProvider runtime={runtime}>
        <LayoutView node={node} />
      </ClientProvider>
    );

    const { rerender } = render(wrap(twoStacks(["left"])));
    const before = screen.getByRole("button", { name: "left" });

    // Duplicate as tab: the left stack gains a second tab.
    rerender(wrap(twoStacks(["left", "dup"])));
    expect(screen.getByRole("button", { name: "left" })).toBe(before);

    // Close that tab again.
    rerender(wrap(twoStacks(["left"])));
    expect(screen.getByRole("button", { name: "left" })).toBe(before);
  });
});
