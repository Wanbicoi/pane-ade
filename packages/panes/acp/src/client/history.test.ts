import { afterEach, describe, expect, test } from "bun:test";
import { seedClientState, seedStore } from "@pane-ade/ui";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import type { AcpBackend, AcpSessionInfo, AcpSnapshot } from "../shared/index.ts";
import { acpSessionProvider, sessionRows } from "./history.ts";
import { sessionKey } from "./panes.ts";
import { useAcpState } from "./state.ts";

const NOW = 1_700_000_000_000;
const opencode: AcpBackend = { command: "opencode", args: ["acp"], env: {} };
const claude: AcpBackend = { command: "claude", args: [], env: {} };

const first: AcpSessionInfo = {
  sessionId: "0123456789abcdef",
  cwd: "/srv/shared/ade",
  title: "Fix tests",
  updatedAt: "2026-02-01T10:30:45Z",
};
const second: AcpSessionInfo = { sessionId: "x", cwd: "/home/me/notes/" };

describe("sessionRows", () => {
  test("keeps the newest first across agents and names each row's agent", () => {
    const rows = sessionRows(
      [
        { session: first, agent: "OpenCode", launch: { backend: opencode } },
        { session: second, agent: "Claude Agent", launch: {} },
      ],
      "",
      new Set(),
    );
    expect(rows.map((row) => row.title)).toEqual(["Fix tests", "Session x"]);
    expect(rows.map((row) => row.value)).toEqual([
      { sessionId: "0123456789abcdef", cwd: "/srv/shared/ade", backend: opencode },
      { sessionId: "x", cwd: "/home/me/notes/" },
    ]);
    expect(rows[0]?.subtitle).toBe("OpenCode · 2026-02-01 10:30 · ade");
    expect(rows[1]?.subtitle).toBe("Claude Agent · notes");
  });

  test("leaves the agent off a row whose chat has none yet", () => {
    const rows = sessionRows([{ session: first, agent: undefined, launch: {} }], "", new Set());
    expect(rows[0]?.subtitle).toBe("2026-02-01 10:30 · ade");
  });

  test("lists a session two chats on one backend report once", () => {
    const rows = sessionRows(
      [
        { session: first, agent: "OpenCode", launch: { backend: opencode } },
        { session: first, agent: "OpenCode, other window", launch: { backend: opencode } },
      ],
      "",
      new Set(),
    );
    expect(rows.map((row) => row.title)).toEqual(["Fix tests"]);
  });

  test("keeps the same id apart when the bundled agents report it, and hands back the agent", () => {
    const rows = sessionRows(
      [
        { session: first, agent: "Claude Agent", launch: {} },
        { session: first, agent: "Codex", launch: { agent: "codex" } },
      ],
      "",
      new Set(),
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.value)).toContainEqual({
      sessionId: first.sessionId,
      cwd: first.cwd,
      agent: "codex",
    });
  });

  test("an explicit claude agent is the same launch as none", () => {
    expect(sessionKey({ agent: "claude" }, "x")).toBe(sessionKey({}, "x"));
    expect(sessionKey({ agent: "codex" }, "x")).not.toBe(sessionKey({}, "x"));
  });

  test("keeps the same id apart when two backends report it", () => {
    const rows = sessionRows(
      [
        { session: first, agent: "OpenCode", launch: { backend: opencode } },
        { session: first, agent: "Claude Agent", launch: { backend: claude } },
      ],
      "",
      new Set(),
    );
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
  });

  test("drops rows the query does not match", () => {
    const rows = sessionRows(
      [{ session: first, agent: "OpenCode", launch: { backend: opencode } }],
      "tests",
      new Set(),
    );
    expect(rows.map((row) => row.title)).toEqual(["Fix tests"]);
  });

  test("marks every session some pane shows as open", () => {
    const rows = sessionRows(
      [
        { session: first, agent: "OpenCode", launch: { backend: opencode } },
        { session: second, agent: "Claude Agent", launch: {} },
      ],
      "",
      new Set([sessionKey({}, "x")]),
    );
    expect(rows.map((row) => row.badge)).toEqual([undefined, "open"]);
  });
});

describe("the session provider", () => {
  afterEach(() => seedStore(useAcpState, { panes: {} }));

  const ready = (agent: string, sessionId: string): AcpSnapshot => ({
    status: { state: "ready", resumed: false, sessionId, canList: true, agent },
    entries: [],
    commands: [],
    modes: null,
    usage: null,
    subagents: [],
    configOptions: [],
  });

  function pane(id: string, config: Record<string, unknown> = {}) {
    return {
      id,
      surfaceId: "w1",
      type: "acp",
      config,
      sort: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
  }

  function setup(sessions: Record<string, AcpSessionInfo[]>) {
    const trpc = fakeTrpc({
      query: (path, input) => {
        if (path !== "acp.listSessions") return undefined;
        const { paneId } = input as { paneId: string };
        return sessions[paneId] ?? [];
      },
    });
    createTestRuntime([], { trpc: trpc.client });
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "w",
          host: "local",
          icon: "folder-open",
          path: "/w",
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: "w2",
          name: "w2",
          host: "local",
          icon: "folder-open",
          path: "/w2",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [pane("p1", { backend: opencode }), pane("p2")],
      surfacePanes: [pane("p3", { backend: opencode })],
      panesByWorkspace: { w1: [pane("p1", { backend: opencode }), pane("p2")], w2: [pane("p4")] },
    });
    useAcpState.getState().setSnapshot("p1", ready("OpenCode", "s1"));
    useAcpState.getState().setSnapshot("p2", ready("Claude Agent", "s2"));
    useAcpState.getState().setSnapshot("p3", ready("OpenCode", "s3"));
    useAcpState.getState().setSnapshot("p4", {
      ...ready("Claude Agent", "s4"),
      status: { state: "busy", resumed: false, sessionId: "s4", agent: "Claude Agent" },
    });
    return trpc;
  }

  async function fetchRows(query = "") {
    const fetch = acpSessionProvider.fetch;
    if (!fetch) throw new Error("the session provider fetches");
    return fetch({
      query,
      workspaceId: "w1",
      limit: 50,
      options: undefined,
      showHidden: false,
      signal: new AbortController().signal,
    });
  }

  test("asks one chat per backend and lists every agent's sessions", async () => {
    const trpc = setup({
      p1: [first],
      p2: [{ ...second, updatedAt: "2026-02-02T10:00:00Z" }],
    });
    const answer = await fetchRows();
    expect(trpc.queries.map((call) => call.input)).toEqual([{ paneId: "p1" }, { paneId: "p2" }]);
    expect(answer.results.map((row) => row.title)).toEqual(["Session x", "Fix tests"]);
    expect(answer.results.map((row) => row.subtitle)).toEqual([
      "Claude Agent · 2026-02-02 10:00 · notes",
      "OpenCode · 2026-02-01 10:30 · ade",
    ]);
    expect(answer.partial).toBe(false);
  });

  test("a chat whose agent fails leaves the other agents' sessions on screen", async () => {
    const trpc = fakeTrpc({
      query: (path, input) => {
        if (path !== "acp.listSessions") return undefined;
        const { paneId } = input as { paneId: string };
        if (paneId === "p1") throw new Error("agent is gone");
        return paneId === "p2" ? [second] : [];
      },
    });
    createTestRuntime([], { trpc: trpc.client });
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "w",
          host: "local",
          icon: "folder-open",
          path: "/w",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [pane("p1", { backend: opencode }), pane("p2")],
      panesByWorkspace: { w1: [pane("p1", { backend: opencode }), pane("p2")] },
    });
    useAcpState.getState().setSnapshot("p1", ready("OpenCode", "s1"));
    useAcpState.getState().setSnapshot("p2", ready("Claude Agent", "s2"));
    const answer = await fetchRows();
    expect(answer.results.map((row) => row.title)).toEqual(["Session x"]);
    expect(answer.partial).toBe(true);
  });

  test("leaves out a chat whose config does not parse instead of calling it the default", async () => {
    const trpc = fakeTrpc({
      query: (path, input) => {
        if (path !== "acp.listSessions") return undefined;
        const { paneId } = input as { paneId: string };
        return paneId === "p2" ? [second] : [];
      },
    });
    createTestRuntime([], { trpc: trpc.client });
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "w",
          host: "local",
          icon: "folder-open",
          path: "/w",
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [pane("p1", { backend: 7 }), pane("p2")],
      panesByWorkspace: { w1: [pane("p1", { backend: 7 }), pane("p2")] },
    });
    useAcpState.getState().setSnapshot("p1", ready("Mistyped", "s1"));
    useAcpState.getState().setSnapshot("p2", ready("Claude Agent", "s2"));
    const answer = await fetchRows();
    expect(trpc.queries.map((call) => call.input)).toEqual([{ paneId: "p2" }]);
    expect(answer.results.map((row) => row.title)).toEqual(["Session x"]);
    expect(answer.partial).toBe(true);
  });
});
