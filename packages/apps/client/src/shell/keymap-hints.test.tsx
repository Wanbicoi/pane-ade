import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { KeymapHints, useKeymapHints } from "@pane-ade/shell";
import { type KeymapConfig, type Pane, seedClientState } from "@pane-ade/ui";
import { createClientRuntime, useKeymap } from "@pane-ade/ui/host";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { withClient } from "../../css-hooks/shell.tsx";

const CONFIG: KeymapConfig = {
  leader: "ctrl+a",
  timeoutMs: 800,
  bindings: {
    "ctrl+a f f": { command: "pane.focusLeft" },
    "ctrl+a f w": { command: "pane.focusRight" },
    "ctrl+a h": { command: "pane.focusUp" },
    "ctrl+a z": { command: "pane.toggleMaximize", scope: "pane" },
  },
};

const FOCUSED_PANE: Pane = {
  id: "pane-1",
  surfaceId: "workspace-1",
  type: "pane",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

// The shell as App mounts it: the keymap reads keys, and the hints read the store it writes.
function Shell(): ReactElement | null {
  useKeymap(CONFIG);
  const hints = useKeymapHints(CONFIG);
  return hints ? <KeymapHints hints={hints} /> : null;
}

describe("the keymap hints", () => {
  beforeEach(() => {
    createClientRuntime([]);
  });
  afterEach(cleanup);

  test("stay hidden while no leader is pressed", () => {
    render(withClient(<Shell />));

    expect(screen.queryByText("pane.focusLeft")).toBeNull();
  });

  test("list the command bound to leader f f", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}");

    expect(screen.getByText("pane.focusLeft")).toBeTruthy();
  });

  test("list the command bound to leader f w", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}");

    expect(screen.getByText("pane.focusRight")).toBeTruthy();
  });

  test("list the command bound to leader h", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}");

    expect(screen.getByText("pane.focusUp")).toBeTruthy();
  });

  test("name the typed prefix once a chord is typed", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}f");

    expect(screen.getByText("<leader> f")).toBeTruthy();
  });

  test("keep the commands that continue the typed prefix", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}f");

    expect(screen.getByText("pane.focusRight")).toBeTruthy();
  });

  test("leave out the commands that do not continue the typed prefix", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}f");

    expect(screen.queryByText("pane.focusUp")).toBeNull();
  });

  test("close once the sequence runs its command", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}ff");

    expect(screen.queryByText("<leader> f")).toBeNull();
  });

  test("close when a chord leaves the sequence", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}q");

    expect(screen.queryByText("pane.focusRight")).toBeNull();
  });

  test("leave out a binding scoped to a pane type that is not focused", async () => {
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}");

    expect(screen.queryByText("pane.toggleMaximize")).toBeNull();
  });

  test("keep a binding scoped to the pane type that is focused", async () => {
    seedClientState({ panes: [FOCUSED_PANE], focusedPaneId: FOCUSED_PANE.id });
    render(withClient(<Shell />));
    const user = userEvent.setup();

    await user.keyboard("{Control>}a{/Control}");

    expect(screen.getByText("pane.toggleMaximize")).toBeTruthy();
  });
});
