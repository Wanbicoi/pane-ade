import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { Button, clientState, seedClientState } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { z } from "zod";
import { ArrangeGuide } from "./ArrangeGuide.tsx";
import { PaneHost } from "./PaneHost.tsx";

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

// A pane that keeps something only its own instance knows, as a transcript keeps its scroll.
function Probe({ pane: { id } }: { pane: Pane }) {
  const [taps, setTaps] = useState(0);
  return (
    <Button onClick={() => setTaps(taps + 1)}>
      {id}:{taps}
    </Button>
  );
}

const manifest: ClientManifest = {
  id: "probe",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: {
    probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) },
    chrome: {
      type: "chrome",
      defaultConfig: {},
      configSchema: z.object({}),
      traits: { fixedSize: "fit" },
    },
  },
  views: {
    probe: { icon: "message-square", title: () => "probe", View: Probe },
    chrome: {
      icon: "message-square",
      title: () => "chrome",
      View: Probe,
    },
  },
};

describe("the pane host", () => {
  test("two panes of one type do not share local state when the host moves between them", async () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({ panes: [pane("a"), pane("b")] });
    const user = userEvent.setup();
    const view = (paneId: string) => (
      <ClientProvider runtime={runtime}>
        <PaneHost paneId={paneId} />
      </ClientProvider>
    );

    const { rerender } = render(view("a"));
    await user.click(screen.getByRole("button", { name: "a:0" }));
    expect(screen.getByRole("button", { name: "a:1" })).toBeDefined();

    rerender(view("b"));

    expect(screen.getByRole("button", { name: "b:0" })).toBeDefined();
  });

  test("a click on a fit-size pane such as the bar does not make it the focused pane", async () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({ panes: [pane("a"), { ...pane("bar"), type: "chrome" }] });
    const user = userEvent.setup();
    const { container } = render(
      <ClientProvider runtime={runtime}>
        <PaneHost paneId="a" />
        <PaneHost paneId="bar" />
      </ClientProvider>,
    );
    const host = (id: string) => container.querySelector(`[data-pane-host="${id}"]`);

    await user.click(screen.getByRole("button", { name: "a:0" }));
    expect(host("a")?.getAttribute("aria-current")).toBe("true");

    await user.click(screen.getByRole("button", { name: "bar:0" }));
    expect(host("bar")?.hasAttribute("aria-current")).toBe(false);
  });

  test("every pane body is marked while a split or dock drag resizes the layout", () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({ panes: [pane("a")] });
    const { container } = render(
      <ClientProvider runtime={runtime}>
        <PaneHost paneId="a" />
      </ClientProvider>,
    );
    const body = container.querySelector<HTMLElement>('[data-pane-ade-slot="pane-body"]');
    expect(body?.hasAttribute("data-resizing")).toBe(false);

    act(() => clientState().setLayoutResizing(true));
    expect(body?.getAttribute("data-resizing")).toBe("true");

    act(() => clientState().setLayoutResizing(false));
    expect(body?.hasAttribute("data-resizing")).toBe(false);
  });
});

describe("the pane relations", () => {
  const owned: ClientManifest = {
    id: "owned",
    version: "0.0.0",
    contract: CONTRACT_VERSION,
    panes: {
      owned: { type: "owned", defaultConfig: {}, configSchema: z.object({}) },
    },
    views: { owned: { icon: "file-diff", title: () => "owned", View: Probe } },
  };
  const chat: Pane = pane("chat");
  const review: Pane = {
    ...pane("review"),
    type: "owned",
    openedBy: "chat",
  };

  function show(paneId: string, panes: Pane[]) {
    const runtime = createTestRuntime([manifest, owned]);
    seedClientState({ panes });
    render(
      <ClientProvider runtime={runtime}>
        <PaneHost paneId={paneId} />
      </ClientProvider>,
    );
  }

  test("a pane with an opener shows an arrow back to it", () => {
    show("review", [chat, review]);
    expect(screen.getByRole("button", { name: "Back to probe" })).toBeDefined();
  });

  test("the arrow is absent once the opening pane is gone", () => {
    show("review", [review]);
    expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
  });

  test("a tab or split of a pane shows the arrow back to it too", () => {
    show("tab", [chat, { ...pane("tab"), openedBy: "chat" }]);
    expect(screen.getByRole("button", { name: "Back to probe" })).toBeDefined();
  });

  test("a pane lists the panes opened from it, by icon", () => {
    show("chat", [chat, review, { ...pane("tab"), openedBy: "chat" }]);
    expect(screen.getByRole("button", { name: "Opened: owned" })).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Opened: owned" })).toHaveLength(1);
  });

  test("a child the store lists twice (in its workspace and in the panes) is listed once", () => {
    const runtime = createTestRuntime([manifest, owned]);
    seedClientState({ panes: [chat, review], panesByWorkspace: { w1: [chat, review] } });
    render(
      <ClientProvider runtime={runtime}>
        <PaneHost paneId="chat" />
      </ClientProvider>,
    );
    expect(screen.getAllByRole("button", { name: "Opened: owned" })).toHaveLength(1);
  });
});

describe("the pane header menu", () => {
  test("a press on an item of the ... menu does not start an arrange drag", async () => {
    const runtime = createTestRuntime([manifest]);
    seedClientState({ panes: [pane("a")] });
    const user = userEvent.setup();
    const { container } = render(
      <ClientProvider runtime={runtime}>
        <PaneHost paneId="a" tiled />
        <ArrangeGuide />
      </ClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Pane menu" }));
    const [item] = await screen.findAllByRole("menuitem");

    await user.pointer([
      { keys: "[MouseLeft>]", target: item, coords: { clientX: 10, clientY: 10 } },
      { coords: { clientX: 60, clientY: 60 } },
    ]);

    expect(container.querySelector('[data-pane-ade-slot="arrange-guide"]')).toBeNull();
    await user.pointer({ keys: "[/MouseLeft]" });
  });
});
