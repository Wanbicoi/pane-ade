/// <reference types="bun" />
import { beforeEach, describe, expect, mock, test } from "bun:test";

const opened: unknown[] = [];
const closed: unknown[] = [];
const providers: unknown[] = [];
const SEARCH = { target: { kind: "pane", type: "search" } };

const realHost = await import("@pane-ade/ui/host");
mock.module("@pane-ade/ui/host", () => ({
  ...realHost,
  getRuntime: () => ({ searchProviders: providers }),
}));

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  clientState: () => ({
    panes: [],
    surfacePanes: [{ id: "search-pane", type: "search", surfaceId: "f_1" }],
    surfaces: { f_1: { id: "f_1", kind: "float" } },
  }),
  trpcSend: (path: string, input: unknown) => closed.push({ path, input }),
  reportError: () => {},
  workbench: {
    open: (request: unknown) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    },
  },
}));

const { searchShell: searchClientManifest } = await import("./manifest.tsx");
const { useSearchState } = await import("./state.ts");
providers.push(
  { kind: "file", prefix: "@" },
  { kind: "text", prefix: "#", mixed: false },
  ...(searchClientManifest.searchProviders ?? []),
);

function beginSession() {
  let picker:
    | (() => { pick(request: { kind: string }): Promise<unknown>; end(): void })
    | undefined;
  searchClientManifest.activate?.({
    registerPicker: (next: typeof picker) => {
      picker = next;
    },
  } as never);
  if (!picker) throw new Error("the search shell registered no picker");
  return picker();
}

// @unit client.search-open-search-test Guard the singleton search pane behavior
function openSearch(args?: Record<string, unknown>): void {
  const command = searchClientManifest.commandHandlers?.["search.open"];
  if (!command) throw new Error('missing command "search.open"');
  command(args);
}

beforeEach(() => {
  opened.length = 0;
  closed.length = 0;
  useSearchState.setState({
    query: "",
    session: null,
    picking: null,
    kind: null,
    autoOpen: false,
  });
});

describe("search.open", () => {
  test("asks the kernel to reveal the search pane, a singleton", () => {
    openSearch();
    expect(opened).toEqual([SEARCH]);
  });

  test("a link opens the search pane beside the pane it was clicked in", () => {
    openSearch({ query: "PROJ-1", sourcePaneId: "p_acp", placement: "tab" });
    expect(opened).toEqual([{ ...SEARCH, from: { paneId: "p_acp" }, placement: "tab" }]);
  });

  test("registers as the picker: a pick lists that kind and resolves with the chosen row", async () => {
    const session = beginSession();
    const chosen = session.pick({ kind: "file" });
    expect(opened).toEqual([SEARCH]);
    expect(useSearchState.getState().picking?.request).toEqual({ kind: "file" });
    const row = { key: "file:/a", kind: "file", title: "a", score: 1, run: () => {} };
    useSearchState.getState().finishPick(row);
    expect(await chosen).toBe(row);
    expect(useSearchState.getState().picking).toBeNull();
  });

  test("a kind argument scopes the pane to that provider, and a plain open clears it", () => {
    useSearchState.setState({ query: "old" });
    openSearch({ kind: "tasks" });
    expect(useSearchState.getState().kind).toBe("tasks");
    expect(useSearchState.getState().query).toBe("");
    expect(opened).toEqual([SEARCH]);
    openSearch();
    expect(useSearchState.getState().kind).toBeNull();
  });

  test("a plain open answers a pending pick with no choice", async () => {
    const session = beginSession();
    const chosen = session.pick({ kind: "file" });
    openSearch();
    expect(await chosen).toBeNull();
    expect(useSearchState.getState().picking).toBeNull();
  });
});

describe("a pick session", () => {
  const row = { key: "file:/a", kind: "file", title: "a", score: 1, run: () => {} };

  test("shows the pane at its first pick only, and keeps it across picks", async () => {
    const session = beginSession();
    const first = session.pick({ kind: "host" });
    useSearchState.getState().finishPick(row);
    await first;
    const second = session.pick({ kind: "folder" });
    useSearchState.getState().finishPick(row);
    await second;
    expect(opened).toEqual([SEARCH]);
    expect(closed).toEqual([]);
  });

  test("a new pick starts with no query or scope left over from the one before", async () => {
    const session = beginSession();
    void session.pick({ kind: "host" });
    useSearchState.setState({ query: "dev", kind: "stale" });
    useSearchState.getState().finishPick(row);
    void session.pick({ kind: "folder" });
    expect(useSearchState.getState()).toMatchObject({ query: "", kind: null });
  });

  test("ending it closes the pane once, and ending again does nothing", async () => {
    const session = beginSession();
    const chosen = session.pick({ kind: "file" });
    useSearchState.getState().finishPick(row);
    await chosen;
    session.end();
    session.end();
    expect(closed).toEqual([{ path: "pane.close", input: { paneId: "search-pane" } }]);
    expect(useSearchState.getState().session).toBeNull();
  });

  test("ending one that never showed the pane closes nothing", () => {
    const session = beginSession();
    session.end();
    expect(closed).toEqual([]);
    expect(opened).toEqual([]);
  });

  test("when the user gave up, ending it does not close the pane a second time", async () => {
    const session = beginSession();
    const chosen = session.pick({ kind: "file" });
    // The pane's own close (Esc or a focus change) ends the session first.
    useSearchState.getState().endSession();
    expect(await chosen).toBeNull();
    session.end();
    expect(closed).toEqual([]);
  });

  test("a pick after the user gave up answers null at once and shows nothing", async () => {
    const session = beginSession();
    void session.pick({ kind: "host" });
    useSearchState.getState().endSession();
    opened.length = 0;
    expect(await session.pick({ kind: "folder" })).toBeNull();
    expect(opened).toEqual([]);
    expect(useSearchState.getState().picking).toBeNull();
  });

  test("a session opened while another waits answers the first with null and leaves it ended", async () => {
    const first = beginSession();
    const waiting = first.pick({ kind: "file" });
    const second = beginSession();
    expect(await waiting).toBeNull();
    // NOTE: The old asker finishing late must not close what the new one shows.
    void second.pick({ kind: "file" });
    closed.length = 0;
    first.end();
    expect(closed).toEqual([]);
    expect(useSearchState.getState().picking).not.toBeNull();
  });

  test("a command that waits before it picks leaves no pick behind when it never asks", () => {
    const session = beginSession();
    session.end();
    expect(useSearchState.getState()).toMatchObject({ session: null, picking: null });
  });
});

describe("search.open with a query", () => {
  test("scope picks the prefix and autoOpen is carried", () => {
    openSearch({ query: "PROJ-12", scope: "files", autoOpen: true });
    expect(useSearchState.getState()).toMatchObject({ query: "@ PROJ-12", autoOpen: true });
    openSearch({ query: "PROJ-12", scope: "text" });
    expect(useSearchState.getState()).toMatchObject({ query: "# PROJ-12", autoOpen: false });
    openSearch({ query: "PROJ-12", scope: "all" });
    expect(useSearchState.getState().query).toBe("PROJ-12");
    expect(opened).toEqual([SEARCH, SEARCH, SEARCH]);
  });

  test("a plain open drops a pending auto-open", () => {
    openSearch({ query: "x", autoOpen: true });
    openSearch();
    expect(useSearchState.getState().autoOpen).toBe(false);
  });
});

describe("search.workspaces", () => {
  test("opens search scoped to workspaces", () => {
    useSearchState.setState({ query: "old", picking: null });
    const command = searchClientManifest.commandHandlers?.["search.workspaces"];
    if (!command) throw new Error('missing command "search.workspaces"');
    command();
    expect(useSearchState.getState().query).toBe("~ ");
    expect(useSearchState.getState().picking).toBeNull();
    expect(opened).toEqual([SEARCH]);
  });
});

describe("search.selection", () => {
  function searchSelection(args?: Record<string, unknown>): void {
    const command = searchClientManifest.commandHandlers?.["search.selection"];
    if (!command) throw new Error('missing command "search.selection"');
    command(args);
  }

  test("searches the text for the first non-blank line of the selection", () => {
    searchSelection({
      selection: { text: "\n   const answer = 42;  \nnext line", cite: "a.ts:3-4" },
      sourcePaneId: "p1",
    });
    expect(useSearchState.getState().query).toBe("# const answer = 42;");
    expect(opened).toEqual([SEARCH]);
  });

  test("does nothing without a selection", () => {
    searchSelection({});
    expect(opened).toEqual([]);
  });
});
