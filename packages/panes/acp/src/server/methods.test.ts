import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pane, WorkspaceLocation } from "@pane-ade/sdk";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import type { AcpOpenOptions, AcpService, AcpSnapshot } from "../shared/contract/index.ts";
import { createAcpMethods } from "./methods.ts";

function pane(id: string, config: unknown, surfaceId = "w1"): Pane {
  return {
    id,
    surfaceId,
    type: "acp",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

interface SetupOptions {
  config?: unknown;
  located?: boolean;
  storedUnder?: string;
  /** The host's home directory; where its pane-ade cache lives. */
  home?: string;
  /** What the session holds after a pick: its modes and options. */
  held?: Pick<AcpSnapshot, "modes" | "configOptions">;
  /** The id of the session the pane runs. */
  session?: string;
  /** The service refuses to start the session again, as it does while the agent waits on the user. */
  refuseReopen?: boolean;
}

function setup(options: SetupOptions = {}) {
  /** The pane's config as the last update left it. */
  let config: unknown = options.config ?? {};
  const calls = {
    reopened: 0,
    opened: [] as AcpOpenOptions[],
    updated: [] as unknown[],
  };
  const started = async (_paneId: string, opts: AcpOpenOptions): Promise<AcpSnapshot> => {
    calls.opened.push(opts);
    return {
      status: { state: "ready", resumed: false, sessionId: options.session },
      entries: [],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      subagents: [],
    };
  };
  const unused = async (): Promise<never> => {
    throw new Error("not used by the methods");
  };
  const acp: AcpService = {
    open: started,
    restart: started,
    load: started,
    reopen: async (paneId, opts) => {
      if (options.refuseReopen) throw new Error("answer or dismiss the agent's question first");
      calls.reopened += 1;
      return started(paneId, opts);
    },
    listSessions: unused,
    fork: unused,
    snapshot: async () => ({
      status: { state: "ready", resumed: false, sessionId: options.session },
      entries: [],
      commands: [],
      modes: options.held?.modes ?? null,
      configOptions: options.held?.configOptions ?? [],
      usage: null,
      subagents: [],
    }),
    prompt: unused,
    cancel: unused,
    unqueue: unused,
    readImage: unused,
    sendNow: unused,
    answer: unused,
    answerQuestion: unused,
    subagent: unused,
    cancelSubagent: unused,
    setMode: async () => undefined,
    setConfigOption: async () => undefined,
    close: unused,
    onEntry: () => () => undefined,
    onStatus: () => () => undefined,
    onCommands: () => () => undefined,
    onModes: () => () => undefined,
    onConfigOptions: () => () => undefined,
    onUsage: () => () => undefined,
    onEntries: () => () => undefined,
    onSubagents: () => () => undefined,
    onSubagentEntry: () => () => undefined,
  };
  const methods = createAcpMethods({
    workspaces: {
      root: async () => "/work",
      host: async () => ({ ...createLocalHost(), home: options.home ?? createLocalHost().home }),
      locate: async (_workspaceId: string, path: string): Promise<WorkspaceLocation> =>
        options.located === false ? { ok: false, reason: "missing" } : { ok: true, path },
    },
    layout: {
      getPane: async (id) => (id === "p1" ? pane("p1", config, options.storedUnder) : null),
    },
    app: {
      updatePane: async (_id, patch) => {
        calls.updated.push(patch.config);
        config = patch.config;
        return pane("p1", patch.config);
      },
    },
    acp,
  });
  return { methods, calls };
}

describe("acp methods", () => {
  test("the snapshot is written as JSON under the host's pane-ade cache", async () => {
    const home = await mkdtemp(join(tmpdir(), "pane-ade-acp-dump-"));
    try {
      const { methods } = setup({ home });
      const path = await methods.dumpSnapshot("w1", "p1");
      expect(path).toBe(`${home}/.cache/pane-ade/acp-snapshots/p1.json`);
      const written = JSON.parse(await readFile(path, "utf8"));
      expect(written.status).toEqual({ state: "ready", resumed: false });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("the options of the config reach the session's open options", async () => {
    const { methods, calls } = setup({
      config: { options: { model: "opus", effort: "high", mode: "plan" } },
    });
    await methods.open("w1", "p1");
    expect(calls.opened[0]).toMatchObject({
      options: { model: "opus", effort: "high", mode: "plan" },
    });
  });

  test("opening a pane writes the session it runs to the pane's config", async () => {
    const { methods, calls } = setup({ config: { cwd: "sub" }, session: "s9" });
    await methods.open("w1", "p1");
    expect(calls.updated).toEqual([{ cwd: "sub", session: "s9", options: {} }]);
  });

  test("loading an earlier session runs it in its own directory and writes that launch to the config", async () => {
    const { methods, calls } = setup({ config: { cwd: "sub", agent: "codex" }, session: "s9" });
    await methods.load("w1", "p1", {
      workspaceId: "w1",
      paneId: "p1",
      session: "s9",
      cwd: "/elsewhere",
    });
    expect(calls.opened.at(-1)).toMatchObject({ cwd: "/elsewhere", session: "s9", backend: null });
    expect(calls.updated[0]).toMatchObject({ cwd: "/elsewhere", session: "s9" });
    expect(calls.updated[0]).not.toHaveProperty("agent");
  });

  test("a pick is written to the pane's config beside the keys it already has", async () => {
    const { methods, calls } = setup({
      config: { cwd: "sub", options: { model: "opus" } },
      held: {
        modes: null,
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            type: "select",
            current: "sonnet",
            values: [{ value: "sonnet", name: "Sonnet" }],
          },
          {
            id: "effort",
            name: "Effort",
            category: "thought_level",
            type: "select",
            current: "low",
            values: [{ value: "low", name: "Low" }],
          },
        ],
      },
    });
    await methods.setConfigOption("p1", "model", "sonnet");
    expect(calls.updated).toEqual([{ cwd: "sub", options: { model: "sonnet", effort: "low" } }]);
  });

  test("a pick of an option with no category, such as the agent, is written to the pane's config", async () => {
    const { methods, calls } = setup({
      config: {},
      held: {
        modes: null,
        configOptions: [
          {
            id: "agent",
            name: "Agent",
            type: "select",
            current: "fwd",
            values: [
              { value: "default", name: "Default" },
              { value: "fwd", name: "fwd" },
            ],
          },
        ],
      },
    });
    await methods.setConfigOption("p1", "agent", "fwd");
    expect(calls.updated).toEqual([{ options: { agent: "fwd" } }]);
  });

  const planned = { current: "plan", available: [{ id: "plan", name: "Plan" }] };

  test("a mode pick is written to the pane's config as the mode", async () => {
    const { methods, calls } = setup({
      config: {},
      held: { modes: planned, configOptions: [] },
    });
    await methods.setMode("p1", "plan");
    expect(calls.updated).toEqual([{ options: { mode: "plan" } }]);
  });

  test("a pick the config already holds writes nothing", async () => {
    const { methods, calls } = setup({
      config: { options: { mode: "plan" } },
      held: { modes: planned, configOptions: [] },
    });
    await methods.setMode("p1", "plan");
    expect(calls.updated).toEqual([]);
  });

  test("the cards toggle writes the flipped key and starts the session again with it", async () => {
    const { methods, calls } = setup({ config: { cwd: "sub" }, session: "s9" });
    await methods.toggleCards("w1", "p1");
    expect(calls.updated[0]).toEqual({ cwd: "sub", cards: false });
    expect(calls.reopened).toBe(1);
    expect(calls.opened[0]).toMatchObject({ cards: false });
    await methods.toggleCards("w1", "p1");
    expect(calls.opened[1]).toMatchObject({ cards: true });
  });

  test("a refused cards toggle leaves the pane's config as it was", async () => {
    const { methods, calls } = setup({ config: { cwd: "sub" }, refuseReopen: true });
    await expect(methods.toggleCards("w1", "p1")).rejects.toThrow("answer or dismiss");
    expect(calls.updated).toEqual([]);
  });

  test("a pane with no config runs the built-in agent in the workspace root", async () => {
    const { methods, calls } = setup();
    await methods.open("w1", "p1");
    expect(calls.opened).toEqual([
      { workspaceId: "w1", host: "local", cwd: "/work", backend: null },
    ]);
  });

  test("a configured backend and a relative cwd resolve against the root", async () => {
    const { methods, calls } = setup({
      config: { backend: { command: "opencode", args: ["acp"] }, cwd: "sub" },
    });
    await methods.restart("w1", "p1");
    expect(calls.opened).toEqual([
      {
        workspaceId: "w1",
        host: "local",
        cwd: "/work/sub",
        backend: { command: "opencode", args: ["acp"], env: {} },
      },
    ]);
  });

  test("a pane in the dock opens in the workspace the client names", async () => {
    const { methods, calls } = setup({ storedUnder: "dock" });
    await methods.open("w1", "p1");
    expect(calls.opened).toEqual([
      { workspaceId: "w1", host: "local", cwd: "/work", backend: null },
    ]);
  });

  test("a config that does not parse is refused, not replaced by the built-in agent", async () => {
    const { methods, calls } = setup({ config: { backend: 7 } });
    await expect(methods.open("w1", "p1")).rejects.toThrow("config of pane p1 is invalid");
    expect(calls.opened).toEqual([]);
  });

  test("an unknown pane and an unusable directory are refused", async () => {
    await expect(setup().methods.open("w1", "nope")).rejects.toThrow("unknown pane");
    await expect(setup({ located: false }).methods.open("w1", "p1")).rejects.toThrow(
      "cannot be used",
    );
  });
});
