import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { seedClientState, seedStore } from "@pane-ade/ui";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import type { AcpBackend, AcpEntry, AcpSnapshot } from "../shared/index.ts";
import { acpPaneDefinition } from "../shared/pane.ts";
import { ACP_SESSION_KIND } from "./history.ts";
import { forgetClosed, pickSession, restart, resync, start } from "./session.ts";
import { useAcpState } from "./state.ts";

afterEach(() => seedStore(useAcpState, { panes: {} }));

function EmptyView() {
  return null;
}

const NOW = 1_700_000_000_000;
const snapshot: AcpSnapshot = {
  status: { state: "ready", resumed: false, agent: "Claude Agent" },
  entries: [{ kind: "message", id: "m1", role: "agent", text: "from the server" }],
  commands: [],
  modes: null,
  configOptions: [],
  usage: null,
  subagents: [],
};

const acpPane = (id: string, config: Record<string, unknown> = {}) => ({
  id,
  surfaceId: "w1",
  type: "acp",
  config,
  sort: 0,
  createdAt: NOW,
  updatedAt: NOW,
});

function setup(
  openPanes: string[],
  answers: { mutate?: (path: string) => unknown; query?: (path: string) => unknown } = {},
  where: { dock?: string[]; elsewhere?: string[] } = {},
) {
  const trpc = fakeTrpc({
    mutate: (path) => answers.mutate?.(path),
    query: (path) => answers.query?.(path),
  });
  createTestRuntime([], { trpc: trpc.client });
  const panes = openPanes.map((id) => acpPane(id));
  const elsewhere = (where.elsewhere ?? []).map((id) => acpPane(id));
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
      ...(where.elsewhere === undefined
        ? []
        : [
            {
              id: "w2",
              name: "w2",
              host: "local",
              icon: "folder-open",
              path: "/w2",
              createdAt: NOW,
              updatedAt: NOW,
            },
          ]),
    ],
    activeWorkspaceId: "w1",
    panes,
    surfacePanes: (where.dock ?? []).map((id) => acpPane(id)),
    panesByWorkspace: {
      w1: panes,
      ...(where.elsewhere === undefined ? {} : { w2: elsewhere }),
    },
  });
  return trpc;
}

const entry = (id: string, text: string): AcpEntry => ({
  kind: "message",
  id,
  role: "agent",
  text,
});

describe("starting a pane's session", () => {
  test("shows what the server returned when nothing has arrived by push", async () => {
    setup(["p1"], { mutate: () => snapshot });
    await start("w1", "p1");
    // The subagents are kept beside the panes, so the pane holds the rest of the snapshot.
    const { subagents: _subagents, ...rest } = snapshot;
    expect(useAcpState.getState().panes.p1).toEqual({ ...rest, error: null });
  });

  test("an entry that arrived first does not hide the reply: the status is still unknown", async () => {
    setup(["p1"], { mutate: () => snapshot });
    useAcpState.getState().upsertEntry("p1", entry("m0", "pushed early"));
    await start("w1", "p1");
    expect(useAcpState.getState().panes.p1?.status).toEqual(snapshot.status);
  });

  test("a reply never overwrites a session the pushes already filled", async () => {
    setup(["p1"], { mutate: () => snapshot });
    const pushed = { state: "busy" as const, resumed: true };
    useAcpState.getState().setStatus("p1", pushed);
    await start("w1", "p1");
    expect(useAcpState.getState().panes.p1?.status).toEqual(pushed);
  });

  test("a failure to start is shown on the pane", async () => {
    setup(["p1"], {
      mutate: () => {
        throw new Error("no such pane");
      },
    });
    await start("w1", "p1");
    expect(useAcpState.getState().panes.p1?.error).toBe("no such pane");
  });

  test("a pane in the dock starts like any other, and its failure is shown, not dropped", async () => {
    setup([], { mutate: () => snapshot }, { dock: ["d1"] });
    await start("w1", "d1");
    expect(useAcpState.getState().panes.d1?.status).toEqual(snapshot.status);
    seedStore(useAcpState, { panes: {} });
    setup(
      [],
      {
        mutate: () => {
          throw new Error("unknown pane d1");
        },
      },
      { dock: ["d1"] },
    );
    await start("w1", "d1");
    expect(useAcpState.getState().panes.d1?.error).toBe("unknown pane d1");
  });

  test("a reply for a pane that closed meanwhile brings nothing back", async () => {
    setup([], { mutate: () => snapshot });
    await start("w1", "gone");
    expect(useAcpState.getState().panes.gone).toBeUndefined();
  });
});

describe("forgetting the conversation of a closed pane", () => {
  test("a pane that moved into the dock, or sits in another workspace, keeps its own", () => {
    setup(["p1"], {}, { dock: ["d1"], elsewhere: ["e1"] });
    const store = useAcpState.getState();
    for (const id of ["p1", "d1", "e1", "gone"]) store.upsertEntry(id, entry("m1", id));
    forgetClosed();
    expect(Object.keys(useAcpState.getState().panes).sort()).toEqual(["d1", "e1", "p1"]);
  });
});

describe("restarting a pane's session", () => {
  test("clears the transcript and the stopped status at once", async () => {
    const trpc = setup(["p1"], { mutate: () => snapshot });
    useAcpState.getState().setSnapshot("p1", {
      status: { state: "error", error: "died", resumed: false },
      entries: [entry("m1", "old")],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      subagents: [],
    });
    const restarting = restart("w1", "p1");
    expect(useAcpState.getState().panes.p1).toEqual({
      status: { state: "starting", resumed: false },
      entries: [],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      error: null,
    });
    await restarting;
    expect(trpc.mutations.map((call) => call.path)).toEqual(["acp.restart"]);
  });

  test("a failure to restart is shown on the pane", async () => {
    setup(["p1"], {
      mutate: () => {
        throw new Error("backend missing");
      },
    });
    await restart("w1", "p1");
    expect(useAcpState.getState().panes.p1?.error).toBe("backend missing");
  });
});

describe("reading the transcripts again after a reconnect", () => {
  test("the server's transcript replaces what the store held", async () => {
    setup(["p1"], { query: () => snapshot });
    useAcpState.getState().upsertEntry("p1", entry("m9", "stale"));
    await resync();
    expect(useAcpState.getState().panes.p1?.entries).toEqual(snapshot.entries);
  });

  test("a pane the server has no session for keeps what it had", async () => {
    setup(["p1"], { query: () => null, mutate: () => snapshot });
    useAcpState.getState().setStatus("p1", { state: "ready", resumed: false });
    useAcpState.getState().upsertEntry("p1", entry("m9", "kept"));
    await resync();
    expect(useAcpState.getState().panes.p1?.entries).toEqual([entry("m9", "kept")]);
  });

  test("a pane the server has no session for (it restarted) opens its session again", async () => {
    const trpc = setup(["p1"], { query: () => null, mutate: () => snapshot });
    useAcpState.getState().upsertEntry("p1", entry("m9", "kept"));
    await resync();
    expect(trpc.mutations.map((call) => call.path)).toEqual(["acp.open"]);
  });
});

describe("picking an earlier session", () => {
  const ready = (sessionId: string, canList = true): AcpSnapshot => ({
    ...snapshot,
    status: { ...snapshot.status, sessionId, canList },
  });

  function pickSetup(
    chosen: string | null,
    config: Record<string, unknown> = {},
    backend?: AcpBackend,
  ) {
    const asked: unknown[] = [];
    const trpc = fakeTrpc({ mutate: () => ({ ...acpPane("p2") }) });
    const manifest: ClientManifest = {
      id: "test",
      version: "0.1.0",
      contract: CONTRACT_VERSION,
      panes: { acp: acpPaneDefinition },
      views: { acp: { icon: "puzzle", title: () => "agent", View: EmptyView } },
      searchProviders: [{ kind: ACP_SESSION_KIND }],
      activate(ctx) {
        ctx.registerPicker(() => ({
          pick: async (request) => {
            asked.push(request);
            if (chosen === null) return null;
            return {
              key: chosen,
              kind: ACP_SESSION_KIND,
              title: chosen,
              score: 1,
              value: {
                sessionId: chosen,
                cwd: "/elsewhere",
                ...(backend === undefined ? {} : { backend }),
              },
              run: () => {},
            };
          },
          end: () => {},
        }));
      },
    };
    createTestRuntime([manifest], { trpc: trpc.client });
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
      panes: [acpPane("p1", config)],
      panesByWorkspace: { w1: [acpPane("p1", config)] },
    });
    useAcpState.getState().setSnapshot("p1", ready("s1"));
    return { asked, trpc };
  }

  test("a session no pane shows opens a new chat that starts from it, in its own directory", async () => {
    const { asked, trpc } = pickSetup("s2");
    await pickSession(acpPane("p1"));
    expect(asked).toEqual([
      { kind: ACP_SESSION_KIND, options: { placeholder: "search every agent's sessions…" } },
    ]);
    expect(useAcpState.getState().panes.p1?.status?.sessionId).toBe("s1");
    expect(trpc.mutations).toEqual([
      {
        path: "pane.create",
        input: {
          type: "acp",
          config: { cwd: "/elsewhere", session: "s2" },
        },
      },
    ]);
  });

  test("a picked session runs the backend its row named, not the asking chat's", async () => {
    const asking = { command: "opencode", args: ["acp"], env: {} };
    const listed = { command: "claude", args: [], env: { PROFILE: "work" } };
    const { trpc } = pickSetup("s2", { backend: asking }, listed);
    await pickSession(acpPane("p1", { backend: asking }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.create",
        input: {
          type: "acp",
          config: { cwd: "/elsewhere", session: "s2", backend: listed },
        },
      },
    ]);
  });

  test("a row from the default agent opens without a backend", async () => {
    const { trpc } = pickSetup("s2", { backend: { command: "opencode", args: ["acp"] } });
    await pickSession(acpPane("p1", { backend: { command: "opencode", args: ["acp"] } }));
    expect(trpc.mutations[0]).toMatchObject({
      path: "pane.create",
      input: { config: { cwd: "/elsewhere", session: "s2" } },
    });
    expect(trpc.mutations[0]?.input).not.toHaveProperty("config.backend");
  });

  test("a session some pane already shows is focused, not opened again", async () => {
    const { trpc } = pickSetup("s1");
    await pickSession(acpPane("p1"));
    expect(trpc.mutations).toEqual([]);
  });

  test("the same id a different backend shows is opened, not focused", async () => {
    const asking = { command: "opencode", args: ["acp"], env: {} };
    const listed = { command: "claude", args: [], env: {} };
    const { trpc } = pickSetup("s1", { backend: asking }, listed);
    await pickSession(acpPane("p1", { backend: asking }));
    expect(trpc.mutations[0]).toMatchObject({
      path: "pane.create",
      input: { config: { session: "s1", backend: listed } },
    });
  });

  test("a session shown by a pane in another workspace is focused too", async () => {
    const { trpc } = pickSetup("s9");
    useAcpState.getState().setSnapshot("p7", ready("s9"));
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
      panes: [acpPane("p1")],
      panesByWorkspace: { w1: [acpPane("p1")], w2: [acpPane("p7")] },
    });
    await pickSession(acpPane("p1"));
    expect(trpc.mutations.some((call) => call.path === "pane.create")).toBe(false);
  });

  test("giving up opens nothing", async () => {
    const gave = pickSetup(null);
    await pickSession(acpPane("p1"));
    expect(gave.trpc.mutations).toEqual([]);
  });

  test("an agent that cannot list is told so and nothing is asked", async () => {
    const { asked } = pickSetup("s2");
    useAcpState.getState().setSnapshot("p1", ready("s1", false));
    await pickSession(acpPane("p1"));
    expect(asked).toEqual([]);
  });

  test("from an empty chat's own history button, the session loads into that chat", async () => {
    const { trpc } = pickSetup("s2");
    useAcpState.getState().setSnapshot("p1", { ...ready("s1"), entries: [] });
    await pickSession(acpPane("p1"), { inChat: true });
    expect(trpc.mutations).toEqual([
      {
        path: "acp.load",
        input: { workspaceId: "w1", paneId: "p1", session: "s2", cwd: "/elsewhere" },
      },
    ]);
  });

  test("from a chat with messages, the session opens in a new chat", async () => {
    const { trpc } = pickSetup("s2");
    await pickSession(acpPane("p1"), { inChat: true });
    expect(trpc.mutations[0]).toMatchObject({ path: "pane.create" });
  });

  test("from the palette, the session opens in a new chat even when the chat is empty", async () => {
    const { trpc } = pickSetup("s2");
    useAcpState.getState().setSnapshot("p1", { ...ready("s1"), entries: [] });
    await pickSession(acpPane("p1"));
    expect(trpc.mutations[0]).toMatchObject({ path: "pane.create" });
  });
});
