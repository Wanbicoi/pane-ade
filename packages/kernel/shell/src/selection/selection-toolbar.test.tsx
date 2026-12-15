import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { Button, runCommand, seedClientState, useSelectionSource } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { z } from "zod";
import { PaneHost } from "../layout/PaneHost.tsx";
import { SelectionToolbar } from "./SelectionToolbar.tsx";

let selected: string | undefined;
let ran: [string, unknown][] = [];

beforeEach(() => {
  selected = undefined;
  ran = [];
});
afterEach(cleanup);

// A pane whose selection the browser does not see, as a terminal's is not.
function Probe({ pane }: { pane: Pane }) {
  const changed = useSelectionSource(pane.id, () =>
    selected === undefined ? undefined : { text: selected, cite: "probe line 1" },
  );
  return (
    <Button
      onClick={() => {
        selected = "hello";
        changed();
      }}
    >
      select
    </Button>
  );
}

const manifest: ClientManifest = {
  id: "probe",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: { probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) } },
  views: { probe: { icon: "file", title: () => "probe", View: Probe } },
  commands: [
    {
      id: "probe.quote",
      title: "Quote it",
      group: "probe",
      selection: {
        order: 1,
        label: "Quote",
        note: {
          actions: [
            { id: "add", label: "Add" },
            { id: "send", label: "Send" },
          ],
        },
      },
    },
    { id: "probe.echo", title: "Echo it", group: "probe", selection: { order: 2, label: "Echo" } },
  ],
  commandHandlers: {
    "probe.quote": (args) => ran.push(["probe.quote", args]),
    "probe.echo": (args) => ran.push(["probe.echo", args]),
  },
};

const probe: Pane = {
  id: "p1",
  surfaceId: "w1",
  type: "probe",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

function show() {
  const runtime = createTestRuntime([manifest]);
  seedClientState({ panes: [probe], focusedPaneId: "p1" });
  render(
    <ClientProvider runtime={runtime}>
      <PaneHost paneId="p1" />
      <SelectionToolbar sheet={false} />
    </ClientProvider>,
  );
  return userEvent.setup();
}

describe("the selection toolbar", () => {
  test("stays away while nothing is selected", () => {
    show();
    expect(screen.queryByRole("toolbar", { name: "Selection actions" })).toBeNull();
  });

  test("runs an action with the selection and the pane it is in", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "select" }));
    await user.click(await screen.findByRole("button", { name: "Echo" }));
    expect(ran).toEqual([
      ["probe.echo", { selection: { text: "hello", cite: "probe line 1" }, sourcePaneId: "p1" }],
    ]);
  });

  test("stays away from the same selection after an action ran on it", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "select" }));
    await user.click(await screen.findByRole("button", { name: "Echo" }));
    expect(screen.queryByRole("toolbar", { name: "Selection actions" })).toBeNull();
  });

  test("an action that asks for a note sends the note and the chosen action", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "select" }));
    await user.click(await screen.findByRole("button", { name: "Quote" }));
    await user.type(screen.getByRole("textbox", { name: /Quote/ }), "why here?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(ran).toEqual([
      [
        "probe.quote",
        {
          selection: { text: "hello", cite: "probe line 1" },
          sourcePaneId: "p1",
          note: { text: "why here?", action: "send" },
        },
      ],
    ]);
  });

  test("a key-bound action reads the focused pane's selection and opens its note box", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "select" }));
    runCommand("probe.quote");
    expect(await screen.findByRole("textbox", { name: /Quote/ })).toBeDefined();
  });

  test("Escape closes the note box without running the action", async () => {
    const user = show();
    await user.click(screen.getByRole("button", { name: "select" }));
    await user.click(await screen.findByRole("button", { name: "Quote" }));
    await user.keyboard("{Escape}");
    expect(ran).toEqual([]);
  });
});
