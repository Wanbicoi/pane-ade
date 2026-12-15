import { afterEach, describe, expect, test } from "bun:test";
import { clientState, seedClientState, seedStore } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ListPane } from "./ListPane.tsx";
import { terminalClientManifest } from "./manifest.tsx";
import { useTerminalState } from "./state.ts";

afterEach(() => {
  cleanup();
  seedStore(useTerminalState, { states: {} });
});

const ROOT = "/home/user/pane-ade";
const NOW = 1_700_000_000_000;

function pane(id: string, type: string, config: Record<string, unknown> = {}) {
  return {
    id,
    surfaceId: "w1",
    type,
    config,
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function setup() {
  const trpc = fakeTrpc({ query: () => [] });
  const runtime = createTestRuntime([terminalClientManifest], { trpc: trpc.client });
  const panes = [
    pane("p1", "terminal", { title: "api" }),
    pane("p2", "terminal", { title: "tests" }),
    pane("p3", "explorer"),
  ];
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeWorkspaceId: "w1",
    panes,
    panesByWorkspace: { w1: panes },
    focusedPaneId: "p1",
  });
  seedStore(useTerminalState, { states: { p1: "running", p2: "exited" } });
  render(
    <ClientProvider runtime={runtime}>
      <ListPane />
    </ClientProvider>,
  );
  return { trpc, user: userEvent.setup() };
}

describe("the terminal list pane", () => {
  test("lists only terminal panes with their live state", () => {
    setup();

    expect(screen.getByRole("button", { name: /^api/ }).textContent).toContain("live");
    expect(screen.getByRole("button", { name: /^tests/ }).textContent).toContain("exited");
    expect(screen.queryByRole("button", { name: /^explorer/ })).toBeNull();
  });

  test("clicking a row focuses its terminal", async () => {
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: /^tests/ }));

    expect(clientState().focusedPaneId).toBe("p2");
  });

  test("the row's close button removes the pane without focusing it", async () => {
    const { trpc, user } = setup();

    await user.click(screen.getByRole("button", { name: "Close tests" }));

    expect(trpc.sent).toContainEqual({ path: "pane.close", input: { paneId: "p2" } });
    expect(clientState().focusedPaneId).toBe("p1");
  });

  test("an empty list explains where terminals come from", () => {
    const trpc = fakeTrpc({ query: () => [] });
    const runtime = createTestRuntime([terminalClientManifest], { trpc: trpc.client });
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "pane-ade",
          host: "local",
          icon: "folder-open",
          path: ROOT,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [],
      panesByWorkspace: { w1: [] },
    });
    render(
      <ClientProvider runtime={runtime}>
        <ListPane />
      </ClientProvider>,
    );

    expect(screen.getByText(/No terminal panes/)).toBeTruthy();
  });
});
