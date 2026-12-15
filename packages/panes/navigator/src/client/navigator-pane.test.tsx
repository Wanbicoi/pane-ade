import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import type { ClientRuntime, Pane } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Place, Stop } from "../shared/index.ts";
import { NavigatorPane } from "./NavigatorPane.tsx";
import { useNavigator } from "./state.ts";
import { emptyTrail, trailOf } from "./trail.ts";

const DEMO: ClientManifest = {
  id: "demo",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { editor: emptyPaneDefinition("editor") },
  views: { editor: { icon: "puzzle", title: () => "editor", View: () => null } },
};

const PANE: Pane = {
  id: "n1",
  surfaceId: "w1",
  type: "navigator",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

let runtime: ClientRuntime | null = null;

beforeEach(() => {
  useNavigator.setState({ trail: emptyTrail(), unavailable: {}, settlingUntil: 0 });
});

afterEach(() => {
  cleanup();
  runtime?.disposeAll();
  runtime = null;
});

function stop(id: string, parentId: string | null, at: number, label: string): Stop {
  const place: Place = {
    paneType: "editor",
    paneId: "p1",
    workspaceId: "w1",
    config: { path: `/w/${label}` },
    view: null,
    label,
  };
  return { id, parentId, at, visitedChild: null, anchor: null, place };
}

function mount() {
  runtime = createTestRuntime([DEMO]);
  const editor = { ...PANE, id: "p1", type: "editor", config: {} };
  runtime.client.store.setState({
    connected: true,
    activeWorkspaceId: "w1",
    panes: [editor],
    panesByWorkspace: { w1: [editor] },
  });
  return render(
    <ClientProvider runtime={runtime}>
      <NavigatorPane pane={PANE} />
    </ClientProvider>,
  );
}

const BRANCHED = [
  stop("a", null, 1, "a.ts"),
  stop("b", "a", 2, "b.ts"),
  stop("c", "b", 3, "c.ts"),
  stop("d", "a", 4, "d.ts"),
];

describe("the navigator pane", () => {
  test("says there is no history yet", () => {
    mount();

    expect(screen.getByText("no places yet")).toBeTruthy();
  });

  test("lists every stop of every branch, newest first, and marks where the user is", () => {
    useNavigator.setState({ trail: trailOf(BRANCHED, "d") });
    mount();

    const rows = within(screen.getByRole("list")).getAllByRole("button");

    expect(rows.map((row) => row.textContent)).toEqual([
      "d.tseditor",
      "c.tseditor",
      "b.tseditor",
      "a.tseditor",
    ]);
    expect(rows.filter((row) => row.getAttribute("aria-current") === "step")).toHaveLength(1);
    expect(rows[0]?.getAttribute("aria-current")).toBe("step");
  });

  test("clicking a stop on another branch goes there", async () => {
    useNavigator.setState({ trail: trailOf(BRANCHED, "d") });
    mount();

    await userEvent.setup().click(screen.getByRole("button", { name: /c\.ts/ }));

    expect(screen.getByRole("button", { name: /c\.ts/ }).getAttribute("aria-current")).toBe("step");
  });
});
