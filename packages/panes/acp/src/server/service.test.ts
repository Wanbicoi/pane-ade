import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TransformStream } from "node:stream/web";
import { pathToFileURL } from "node:url";
import { type AgentApp, agent, methods, type SessionConfigOption } from "@agentclientprotocol/sdk";
import { AGENT_METHODS as UNSTABLE_AGENT_METHODS } from "@agentclientprotocol/sdk/unstable";
import type { Host } from "@pane-ade/sdk";
import {
  localEndpoint,
  remoteService,
  runConformance,
  serializingEndpoint,
} from "@pane-ade/sdk/server";
import { z } from "zod";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import { acpConformance } from "../conformance/index.ts";
import {
  ACP_CONTRACT,
  type AcpEntry,
  type AcpImage,
  type AcpOpenOptions,
  type AcpService,
  type AcpStatus,
  type AcpSubagent,
} from "../shared/contract/index.ts";
import type { AgentConnector, AgentLink } from "./backend.ts";
import { createAcpService } from "./service.ts";
import { createSessionStore } from "./store.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function scratch(): Promise<string> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-acp-")));
  dirs.push(dir);
  return dir;
}

/** The part of a `session/fork` request the fake reads: an unstable method, so the stable builder takes its parser. */
const forkRequest = z.object({ sessionId: z.string() });

/**
 * The part of a `session/new` request the fake reads. Its own parser, since the stable one
 * refuses the unstable `acp` MCP server the cards add.
 */
const newSessionRequest = z.object({
  cwd: z.string(),
  mcpServers: z.array(z.unknown()),
  systemPrompt: z.unknown().optional(),
});

/** A text block of a prompt, as the fake agent reads it. */
const textBlock = z.object({ type: z.literal("text"), text: z.string() });

interface FakeOptions {
  loadSession?: boolean;
  images?: boolean;
  onPrompt?: (blocks: readonly unknown[]) => void;
  onInitialize?: (clientCapabilities: unknown) => void;
  outside?: string;
  commands?: { name: string; description: string; input?: { hint: string } | null }[];
  modes?: {
    currentModeId: string;
    availableModes: { id: string; name: string; description?: string | null }[];
  };
  onSetMode?: (modeId: string) => void;
  configOptions?: SessionConfigOption[];
  onSetConfigOption?: (configId: string, value: string | boolean) => void;
  sessions?: { sessionId: string; cwd: string; title?: string; updatedAt?: string }[];
  /** Advertise `session/fork`, and record the session each fork copies. */
  forks?: boolean;
  onFork?: (sessionId: string) => void;
  onList?: (cwd: string | null | undefined) => void;
  /** A title the agent replays when it loads the session. */
  replayTitle?: string;
  /** The session a cancel names, as the agent receives it. */
  onCancel?: (sessionId: string) => void;
  /** The outcome of the permission prompt a subagent asked for, as the agent received it. */
  onChildAnswer?: (outcome: string) => void;
  /** Advertise MCP servers over ACP and an appended system prompt, as the Claude adapter does. */
  cards?: boolean;
  /** The MCP servers and system prompt a new session carries, as the agent receives them. */
  onNewSession?: (params: { mcpServers: unknown[]; systemPrompt?: unknown }) => void;
}

/** The unstable MCP-over-ACP capability, which the stable capability type does not list. */
const overAcp = { http: false, acp: true };

function fakeAgent(options: FakeOptions = {}): AgentConnector {
  return () =>
    linked(
      agent({ name: "fake" })
        .onNotification(methods.agent.session.cancel, ({ params }) => {
          options.onCancel?.(params.sessionId);
        })
        .onRequest(methods.agent.initialize, ({ params }) => {
          options.onInitialize?.(params.clientCapabilities);
          return {
            protocolVersion: 1,
            agentCapabilities: {
              loadSession: options.loadSession ?? true,
              ...(options.images ? { promptCapabilities: { image: true } } : {}),
              ...(options.cards ? { mcpCapabilities: overAcp } : {}),
              ...(options.sessions || options.forks || options.cards
                ? {
                    sessionCapabilities: {
                      ...(options.sessions ? { list: {} } : {}),
                      ...(options.forks ? { fork: {} } : {}),
                      ...(options.cards ? { systemPrompt: {} } : {}),
                    },
                  }
                : {}),
            },
            agentInfo: { name: "fake", version: "1" },
          };
        })
        .onRequest(
          UNSTABLE_AGENT_METHODS.session_fork,
          { parse: (params) => forkRequest.parse(params) },
          ({ params }) => {
            options.onFork?.(params.sessionId);
            return { sessionId: `${params.sessionId}-fork` };
          },
        )
        .onRequest(methods.agent.session.list, ({ params }) => {
          options.onList?.(params.cwd);
          return {
            sessions: options.sessions ?? [],
          };
        })
        .onRequest(methods.agent.session.new, newSessionRequest, async ({ params, client }) => {
          options.onNewSession?.({
            mcpServers: params.mcpServers,
            ...(params.systemPrompt == null ? {} : { systemPrompt: params.systemPrompt }),
          });
          if (options.commands) {
            await client.notify(methods.client.session.update, {
              sessionId: "s1",
              update: {
                sessionUpdate: "available_commands_update",
                availableCommands: options.commands,
              },
            });
          }
          return {
            sessionId: "s1",
            ...(options.modes ? { modes: options.modes } : {}),
            ...(options.configOptions ? { configOptions: options.configOptions } : {}),
          };
        })
        .onRequest(methods.agent.session.setMode, ({ params }) => {
          options.onSetMode?.(params.modeId);
          return {};
        })
        .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
          options.onSetConfigOption?.(params.configId, params.value);
          const configOptions = (options.configOptions ?? []).map((option): SessionConfigOption => {
            if (option.id !== params.configId) return option;
            return option.type === "boolean"
              ? { ...option, currentValue: params.value === true }
              : {
                  ...option,
                  currentValue:
                    typeof params.value === "string" ? params.value : option.currentValue,
                };
          });
          return { configOptions };
        })
        .onRequest(methods.agent.session.load, async ({ params, client }) => {
          if (options.replayTitle !== undefined) {
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: { sessionUpdate: "session_info_update", title: options.replayTitle },
            });
          }
          await client.notify(methods.client.session.update, {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "user_message_chunk",
              content: { type: "text", text: "earlier" },
            },
          });
          await client.notify(methods.client.session.update, {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "answer" },
            },
          });
          return {};
        })
        .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
          options.onPrompt?.(params.prompt);
          const first = params.prompt[0];
          const text = first?.type === "text" ? first.text : "";
          const say = (chunk: string) =>
            client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: chunk },
              },
            });
          if (text.startsWith("modeto ")) {
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: { sessionUpdate: "current_mode_update", currentModeId: text.slice(7) },
            });
          } else if (text === "usage") {
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: { sessionUpdate: "usage_update", used: 42_000, size: 200_000 },
            });
          } else if (text === "configupdate") {
            // The agent changes an option itself, as it may after a rate-limit fallback.
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "config_option_update",
                configOptions: (options.configOptions ?? []).map((option): SessionConfigOption => {
                  if (option.id !== "model" || option.type !== "select") return option;
                  return { ...option, currentValue: "sonnet" };
                }),
              },
            });
          } else if (text.startsWith("title ")) {
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "session_info_update",
                title: text.slice(6) === "none" ? null : text.slice(6),
              },
            });
          } else if (text.startsWith("perm") || text === "card") {
            const answer = await client.request(methods.client.session.requestPermission, {
              sessionId: params.sessionId,
              toolCall: {
                toolCallId: "c1",
                title: text === "card" ? "pane-ade-ui: show_ui" : "Run rm",
              },
              options: [
                { optionId: "yes", name: "Allow", kind: "allow_once" },
                { optionId: "no", name: "Reject", kind: "reject_once" },
              ],
            });
            await say(
              `outcome:${answer.outcome.outcome === "selected" ? answer.outcome.optionId : "cancelled"}`,
            );
          } else if (text === "askend") {
            // The question goes out and the turn ends without waiting for the answer.
            void client
              .request(methods.client.elicitation.create, {
                mode: "form",
                sessionId: params.sessionId,
                message: "Which library?",
                requestedSchema: {
                  type: "object",
                  properties: { q0: { type: "string", title: "Library" } },
                },
              })
              .then((reply) => say(`reply:${JSON.stringify(reply)}`));
          } else if (text === "ask") {
            const reply = await client.request(methods.client.elicitation.create, {
              mode: "form",
              sessionId: params.sessionId,
              message: "Which library?",
              requestedSchema: {
                type: "object",
                properties: {
                  q0: {
                    type: "string",
                    title: "Library",
                    oneOf: [
                      { const: "zod", title: "zod" },
                      { const: "valibot", title: "valibot" },
                    ],
                  },
                  q0_custom: { type: "string", title: "Other" },
                },
              },
            });
            await say(`reply:${JSON.stringify(reply)}`);
          } else if (text === "askurl") {
            const reply = await client.request(methods.client.elicitation.create, {
              mode: "url",
              sessionId: params.sessionId,
              message: "Sign in",
              elicitationId: "e1",
              url: "https://example.test/login",
            });
            await say(`reply:${JSON.stringify(reply)}`);
          } else if (text === "askodd") {
            const reply = await client.request(methods.client.elicitation.create, {
              mode: "form",
              sessionId: params.sessionId,
              message: "Pick a colour",
              requestedSchema: { type: "object", properties: { x: { type: "object" } } },
            });
            await say(`reply:${JSON.stringify(reply)}`);
          } else if (text === "subagent") {
            // A subagent the Claude adapter would run: it can be cancelled, and it asks permission.
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "subagent_update",
                sessionId: "child-1",
                title: "Find callers",
                description: "Looks for the callers",
                capabilities: { cancel: {} },
                state: { state: "running" },
              },
            });
            await client.notify(methods.client.session.update, {
              sessionId: "child-1",
              update: {
                sessionUpdate: "agent_message_chunk",
                content: { type: "text", text: "child reply" },
              },
            });
            const answer = await client.request(methods.client.session.requestPermission, {
              sessionId: "child-1",
              toolCall: { toolCallId: "cc1", title: "Run ls" },
              options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
            });
            options.onChildAnswer?.(answer.outcome.outcome);
          } else if (text === "subagent-plain") {
            // A subagent that advertised no cancel.
            await client.notify(methods.client.session.update, {
              sessionId: params.sessionId,
              update: {
                sessionUpdate: "subagent_update",
                sessionId: "child-2",
                title: "Review the diff",
                state: { state: "idle" },
              },
            });
          } else if (text.startsWith("blocks")) {
            const blocks = params.prompt.map((block) =>
              block.type === "resource_link" ? `link:${block.name}:${block.uri}` : block.type,
            );
            await say(`blocks:${blocks.join(",")}`);
          } else if (text !== "silent") {
            await say("hello ");
            await say("world");
          }
          return { stopReason: "end_turn" };
        }),
    );
}

/**
 * NOTE: Joins an agent to the session over a pair of Node streams. The SDK's own
 * in-process connect builds its streams from the globals, and the repo's DOM
 * preload replaces those with ones the SDK cannot read.
 */
function linked(app: AgentApp): AgentLink {
  const toAgent = new TransformStream();
  const toClient = new TransformStream();
  app.connect({ readable: toAgent.readable, writable: toClient.writable });
  return {
    target: { readable: toClient.readable, writable: toAgent.writable },
    exited: new Promise<string>(() => undefined),
    dispose: () => undefined,
  };
}

const log = (): void => undefined;

const here = createLocalHost();
const localHosts = async (): Promise<Host> => here;

async function harness(connect: AgentConnector = fakeAgent()) {
  const dir = await scratch();
  const logs: Array<["info" | "warn" | "error", string]> = [];
  const record = (level: "info" | "warn" | "error", message: string): void => {
    logs.push([level, message]);
  };
  const store = createSessionStore(join(dir, "sessions.json"), record);
  const service = createAcpService({
    connect,
    hostFor: localHosts,
    store,
    log: record,
  });
  const entries: AcpEntry[] = [];
  const statuses: AcpStatus[] = [];
  service.onEntry((event) => entries.push(event.entry));
  service.onStatus((event) => statuses.push(event.status));
  const options: AcpOpenOptions = { workspaceId: "w1", cwd: dir, backend: null };
  return { dir, service, store, entries, statuses, options, logs };
}

/** Waits until an asynchronous check holds; the check runs on a short poll. */
async function until(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("the condition never held");
}

function eventually(service: AcpService, check: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const stops: (() => void)[] = [];
    const run = (): void => {
      if (!check()) return;
      for (const stop of stops) stop();
      resolve();
    };
    stops.push(service.onEntry(run), service.onStatus(run));
    run();
  });
}

function messages(entries: readonly AcpEntry[]): string[] {
  const latest = new Map<string, AcpEntry>();
  for (const entry of entries) latest.set(entry.id, entry);
  return [...latest.values()].flatMap((entry) =>
    entry.kind === "message" ? [`${entry.role}:${entry.text}`] : [],
  );
}

const said = (entries: readonly AcpEntry[], text: string): boolean =>
  messages(entries).includes(`agent:${text}`);

function turn(
  service: AcpService,
  text: string,
  mentions: string[] = [],
  images: AcpImage[] = [],
): Promise<void> {
  return service.prompt("p1", text, mentions, images);
}

describe("acp service", () => {
  test("open starts a ready session and remembers its id", async () => {
    const { service, store, options } = await harness();
    const snapshot = await service.open("p1", options);
    expect(snapshot.status).toMatchObject({
      state: "ready",
      sessionId: "s1",
      resumed: false,
      agent: "fake",
    });
    expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "local" });
  });

  test("readImage returns an image file from any directory and refuses the rest", async () => {
    const { service, options } = await harness();
    await service.open("p1", options);
    await writeFile(join(options.cwd, "a.PNG"), Buffer.from("png-bytes"));
    await writeFile(join(options.cwd, "notes.txt"), "text");
    const outside = await scratch();
    await writeFile(join(outside, "b.png"), "x");
    expect((await service.readImage("p1", join(outside, "b.png"))).data).toBe(
      Buffer.from("x").toString("base64"),
    );
    expect(await service.readImage("p1", join(options.cwd, "a.PNG"))).toEqual({
      mimeType: "image/png",
      data: Buffer.from("png-bytes").toString("base64"),
    });
    await expect(service.readImage("p1", join(options.cwd, "notes.txt"))).rejects.toThrow(
      "not a png",
    );
    await expect(service.readImage("p1", join(options.cwd, "gone.png"))).rejects.toThrow();
    await expect(service.readImage("p1", "a.png")).rejects.toThrow("must be absolute");
    await expect(service.readImage("nope", join(options.cwd, "a.PNG"))).rejects.toThrow(
      "no agent session",
    );
  });

  test("the commands the agent offers reach the snapshot and the subscribers", async () => {
    const { service, options } = await harness(
      fakeAgent({
        commands: [
          { name: "compact", description: "Compact the conversation" },
          { name: "model", description: "Switch model", input: { hint: "<name>" } },
          { name: "simplify", description: "Review the changed code" },
          { name: "mcp:docs:search", description: "Search the docs" },
        ],
      }),
    );
    const heard: string[][] = [];
    // NOTE: The commands are classified against the skills on disk, so they land after `open` may
    // have returned: wait for the push rather than assuming the first snapshot has them.
    const offered = new Promise<void>((resolve) =>
      service.onCommands((event) => {
        heard.push(event.commands.map((command) => command.name));
        resolve();
      }),
    );
    await service.open("p1", options);
    await offered;
    const snapshot = await service.snapshot("p1");
    expect(snapshot?.commands).toEqual([
      { name: "compact", kind: "command", description: "Compact the conversation" },
      { name: "model", kind: "command", description: "Switch model", hint: "<name>" },
      { name: "simplify", kind: "skill", description: "Review the changed code" },
      { name: "mcp:docs:search", kind: "mcp", description: "Search the docs" },
    ]);
    expect(heard).toEqual([["compact", "model", "simplify", "mcp:docs:search"]]);
  });

  test("an agent that offers no commands leaves the list empty", async () => {
    const { service, options } = await harness();
    expect((await service.open("p1", options)).commands).toEqual([]);
  });

  test("open on a running session returns it instead of starting another", async () => {
    const { service, options } = await harness();
    await service.open("p1", options);
    const again = await service.open("p1", options);
    expect(again.status.state).toBe("ready");
  });

  test("the context usage the agent reports reaches the snapshot and the subscribers", async () => {
    const { service, options } = await harness();
    const heard: Array<{ used: number; size: number } | null> = [];
    service.onUsage((event) => heard.push(event.usage));
    const opened = await service.open("p1", options);
    expect(opened.usage).toBeNull();
    await turn(service, "usage");
    await eventually(service, () => heard.length > 0);
    expect(heard).toEqual([{ used: 42_000, size: 200_000 }]);
    expect((await service.snapshot("p1"))?.usage).toEqual({ used: 42_000, size: 200_000 });
  });

  test("a pane opened on an earlier session takes that session's title when the agent replays none", async () => {
    const { service, options } = await harness(
      fakeAgent({ sessions: [{ sessionId: "s1", cwd: "/work", title: "Fix the parser" }] }),
    );
    const opened = await service.open("p1", { ...options, session: "s1" });
    expect(opened.status).toMatchObject({
      sessionId: "s1",
      resumed: true,
      title: "Fix the parser",
    });
  });

  test("the session title the agent reports reaches the status, and null clears it", async () => {
    const { service, statuses, options } = await harness();
    const opened = await service.open("p1", options);
    expect(opened.status.title).toBeUndefined();
    await turn(service, "title Fix the parser");
    await eventually(service, () => statuses.some((status) => status.title === "Fix the parser"));
    expect((await service.snapshot("p1"))?.status.title).toBe("Fix the parser");
    await turn(service, "title none");
    await eventually(service, () => statuses.at(-1)?.title === undefined);
    expect((await service.snapshot("p1"))?.status.title).toBeUndefined();
  });

  test("a prompt streams into one agent message and the session goes ready again", async () => {
    const { service, entries, statuses, options } = await harness();
    await service.open("p1", options);
    await turn(service, "hi");
    await eventually(
      service,
      () => said(entries, "hello world") && statuses.at(-1)?.state === "ready",
    );
    expect(messages(entries)).toEqual(["user:hi", "agent:hello world"]);
    expect((await service.snapshot("p1"))?.status).toMatchObject({
      state: "ready",
      agent: "fake",
      sessionId: "s1",
    });
  });

  test("two prompts that get no reply stay two messages", async () => {
    const { service, entries, statuses, options } = await harness();
    await service.open("p1", options);
    await turn(service, "silent");
    await eventually(service, () => statuses.at(-1)?.state === "ready");
    await turn(service, "silent");
    await eventually(service, () => statuses.at(-1)?.state === "ready");
    expect(messages(entries)).toEqual(["user:silent", "user:silent"]);
  });

  test("a permission prompt waits for the user and passes the choice to the agent", async () => {
    const { service, entries, options } = await harness();
    await service.open("p1", options);
    await turn(service, "perm");
    await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
    const permission = entries.find((entry) => entry.kind === "permission");
    expect(permission?.kind === "permission" && permission.outcome).toBeUndefined();
    await service.answer("p1", permission?.id ?? "", "yes");
    await eventually(service, () => said(entries, "outcome:yes"));
    const settled = entries.filter((entry) => entry.id === permission?.id).at(-1);
    expect(settled?.kind === "permission" && settled.outcome).toBe("yes");
  });

  test("the card tool runs without asking the user", async () => {
    const { service, entries, options } = await harness();
    await service.open("p1", options);
    await turn(service, "card");
    await eventually(service, () => said(entries, "outcome:yes"));
    expect(entries.some((entry) => entry.kind === "permission")).toBe(false);
  });

  test("an agent that takes MCP over ACP gets the card tool and its rule", async () => {
    const started: { mcpServers: unknown[]; systemPrompt?: unknown }[] = [];
    const { service, options } = await harness(
      fakeAgent({ cards: true, onNewSession: (params) => started.push(params) }),
    );
    const snapshot = await service.open("p1", options);
    expect(snapshot.status.canCards).toBe(true);
    expect(started[0]?.mcpServers).toEqual([
      expect.objectContaining({ type: "acp", name: "pane-ade-ui" }),
    ]);
    expect(JSON.stringify(started[0]?.systemPrompt)).toContain("show_ui");
  });

  test("cards off, or an agent without MCP over ACP, starts with neither", async () => {
    const started: { mcpServers: unknown[]; systemPrompt?: unknown }[] = [];
    const off = await harness(
      fakeAgent({ cards: true, onNewSession: (params) => started.push(params) }),
    );
    await off.service.open("p1", { ...off.options, cards: false });
    const without = await harness(fakeAgent({ onNewSession: (params) => started.push(params) }));
    const snapshot = await without.service.open("p1", without.options);
    expect(snapshot.status.canCards).toBe(false);
    expect(started).toEqual([{ mcpServers: [] }, { mcpServers: [] }]);
  });

  test("reopening waits for the turn to end", async () => {
    const { service, entries, options } = await harness();
    await service.open("p1", options);
    await turn(service, "perm");
    await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
    await expect(service.reopen("p1", options)).rejects.toThrow("finish its turn");
  });

  test("an option the agent did not offer, or a prompt already answered, is refused", async () => {
    const { service, entries, options } = await harness();
    await service.open("p1", options);
    await turn(service, "perm");
    await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
    const id = entries.find((entry) => entry.kind === "permission")?.id ?? "";
    await expect(service.answer("p1", id, "allow-everything")).rejects.toThrow("did not offer");
    await service.answer("p1", id, "no");
    await expect(service.answer("p1", id, "yes")).rejects.toThrow("not waiting");
    await eventually(service, () => said(entries, "outcome:no"));
  });

  describe("the agent's modes", () => {
    const modes = {
      currentModeId: "default",
      availableModes: [
        { id: "default", name: "Default", description: "Ask before editing" },
        { id: "plan", name: "Plan" },
      ],
    };

    test("the modes a session starts with are in the snapshot, with the current one", async () => {
      const { service, options } = await harness(fakeAgent({ modes }));
      expect((await service.open("p1", options)).modes).toEqual({
        current: "default",
        available: [
          { id: "default", name: "Default", description: "Ask before editing" },
          { id: "plan", name: "Plan" },
        ],
      });
    });

    test("an agent with no modes leaves them null", async () => {
      const { service, options } = await harness();
      expect((await service.open("p1", options)).modes).toBeNull();
    });

    test("switching sends the mode to the agent and shows it at once", async () => {
      const asked: string[] = [];
      const { service, options } = await harness(
        fakeAgent({ modes, onSetMode: (id) => asked.push(id) }),
      );
      await service.open("p1", options);
      const heard: (string | undefined)[] = [];
      service.onModes((event) => heard.push(event.modes?.current));
      await service.setMode("p1", "plan");
      expect(asked).toEqual(["plan"]);
      expect(heard).toEqual(["plan"]);
      expect((await service.snapshot("p1"))?.modes?.current).toBe("plan");
    });

    test("a mode the agent did not offer is refused and nothing is sent", async () => {
      const asked: string[] = [];
      const { service, options } = await harness(
        fakeAgent({ modes, onSetMode: (id) => asked.push(id) }),
      );
      await service.open("p1", options);
      await expect(service.setMode("p1", "yolo")).rejects.toThrow("did not offer");
      expect(asked).toEqual([]);
    });

    test("the mode the pane's config names is selected when the session starts", async () => {
      const asked: string[] = [];
      const { service, options } = await harness(
        fakeAgent({ modes, onSetMode: (id) => asked.push(id) }),
      );
      const snapshot = await service.open("p1", { ...options, options: { mode: "plan" } });
      expect(asked).toEqual(["plan"]);
      expect(snapshot.modes?.current).toBe("plan");
    });

    test("a start mode the agent does not offer is skipped and the session still starts", async () => {
      const asked: string[] = [];
      const { service, options } = await harness(
        fakeAgent({ modes, onSetMode: (id) => asked.push(id) }),
      );
      const snapshot = await service.open("p1", { ...options, options: { mode: "yolo" } });
      expect(asked).toEqual([]);
      expect(snapshot.status.state).toBe("ready");
    });

    test("a saved preference the model does not offer is skipped without a warning", async () => {
      const { service, options, logs } = await harness();
      const snapshot = await service.open("p1", { ...options, options: { fast: "off" } });
      expect(snapshot.status.state).toBe("ready");
      expect(logs.filter(([level]) => level === "warn")).toEqual([]);
    });

    test("an agent with no modes refuses to switch", async () => {
      const { service, options } = await harness();
      await service.open("p1", options);
      await expect(service.setMode("p1", "plan")).rejects.toThrow("did not offer");
    });

    test("the agent moving itself updates the current mode", async () => {
      const { service, statuses, options } = await harness(fakeAgent({ modes }));
      await service.open("p1", options);
      const heard: (string | undefined)[] = [];
      service.onModes((event) => heard.push(event.modes?.current));
      await turn(service, "modeto plan");
      await eventually(service, () => statuses.at(-1)?.state === "ready");
      expect(heard).toEqual(["plan"]);
      expect((await service.snapshot("p1"))?.modes?.current).toBe("plan");
    });
  });

  describe("the agent's session options", () => {
    const configOptions: SessionConfigOption[] = [
      {
        id: "model",
        name: "Model",
        description: "AI model to use",
        category: "model",
        type: "select",
        currentValue: "opus",
        options: [
          { value: "opus", name: "Opus" },
          { value: "sonnet", name: "Sonnet", description: "Fast" },
        ],
      },
      {
        id: "effort",
        name: "Effort",
        category: "thought_level",
        type: "select",
        currentValue: "high",
        options: [
          {
            group: "levels",
            name: "Levels",
            options: [
              { value: "low", name: "Low" },
              { value: "high", name: "High" },
            ],
          },
        ],
      },
      {
        id: "fast",
        name: "Fast mode",
        type: "select",
        currentValue: "off",
        options: [
          { value: "off", name: "Off" },
          { value: "on", name: "On" },
        ],
      },
    ];

    test("the options a session starts with are in the snapshot, groups flattened", async () => {
      const { service, options } = await harness(fakeAgent({ configOptions }));
      const heard: string[][] = [];
      service.onConfigOptions((event) =>
        heard.push(event.configOptions.map((option) => option.id)),
      );
      expect((await service.open("p1", options)).configOptions).toEqual([
        {
          id: "model",
          name: "Model",
          description: "AI model to use",
          category: "model",
          type: "select",
          current: "opus",
          values: [
            { value: "opus", name: "Opus" },
            { value: "sonnet", name: "Sonnet", description: "Fast" },
          ],
        },
        {
          id: "effort",
          name: "Effort",
          category: "thought_level",
          type: "select",
          current: "high",
          values: [
            { value: "low", name: "Low" },
            { value: "high", name: "High" },
          ],
        },
        {
          id: "fast",
          name: "Fast mode",
          type: "select",
          current: "off",
          values: [
            { value: "off", name: "Off" },
            { value: "on", name: "On" },
          ],
        },
      ]);
      expect(heard).toEqual([["model", "effort", "fast"]]);
    });

    test("an agent that offers no options leaves the list empty", async () => {
      const { service, options } = await harness();
      expect((await service.open("p1", options)).configOptions).toEqual([]);
    });

    test("setting an option sends it and shows the list the agent returns", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const { service, options } = await harness(
        fakeAgent({
          configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      await service.open("p1", options);
      const heard: Array<string | boolean> = [];
      service.onConfigOptions((event) =>
        heard.push(event.configOptions.find((option) => option.id === "model")?.current ?? ""),
      );
      await service.setConfigOption("p1", "model", "sonnet");
      expect(asked).toEqual([["model", "sonnet"]]);
      expect(heard).toEqual(["sonnet"]);
      expect(
        (await service.snapshot("p1"))?.configOptions.find((option) => option.id === "model")
          ?.current,
      ).toBe("sonnet");
    });

    test("the model and effort the pane's config names are selected when the session starts", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const { service, options } = await harness(
        fakeAgent({
          configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      const snapshot = await service.open("p1", {
        ...options,
        options: { effort: "low", model: "sonnet" },
      });
      expect(asked).toEqual([
        ["model", "sonnet"],
        ["effort", "low"],
      ]);
      expect(snapshot.status.state).toBe("ready");
    });

    test("a start model the agent does not offer is skipped and the session still starts", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const { service, options } = await harness(
        fakeAgent({
          configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      const snapshot = await service.open("p1", { ...options, options: { model: "gpt-9" } });
      expect(asked).toEqual([]);
      expect(snapshot.status.state).toBe("ready");
    });

    test("a start effort level the agent already holds is not sent", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const { service, options } = await harness(
        fakeAgent({
          configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      await service.open("p1", { ...options, options: { effort: "high" } });
      expect(asked).toEqual([]);
    });

    test("a boolean option takes true or false", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const cacheOptions = [{ id: "cache", name: "Cache", type: "boolean", currentValue: false }];
      const { service, options } = await harness(
        fakeAgent({
          configOptions: cacheOptions as typeof configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      await service.open("p1", options);
      await service.setConfigOption("p1", "cache", true);
      expect(asked).toEqual([["cache", true]]);
      await expect(service.setConfigOption("p1", "cache", "on")).rejects.toThrow(
        "takes true or false",
      );
      expect(asked).toEqual([["cache", true]]);
    });

    test("an option or value the agent did not offer is refused and nothing is sent", async () => {
      const asked: Array<[string, string | boolean]> = [];
      const { service, options } = await harness(
        fakeAgent({
          configOptions,
          onSetConfigOption: (configId, value) => asked.push([configId, value]),
        }),
      );
      await service.open("p1", options);
      await expect(service.setConfigOption("p1", "temperature", "hot")).rejects.toThrow(
        "did not offer",
      );
      await expect(service.setConfigOption("p1", "model", "haiku")).rejects.toThrow(
        "does not offer",
      );
      expect(asked).toEqual([]);
    });

    test("the agent changing the options updates the list", async () => {
      const { service, statuses, options } = await harness(fakeAgent({ configOptions }));
      await service.open("p1", options);
      const heard: Array<string | boolean> = [];
      service.onConfigOptions((event) =>
        heard.push(event.configOptions.find((option) => option.id === "model")?.current ?? ""),
      );
      await turn(service, "configupdate");
      await eventually(service, () => statuses.at(-1)?.state === "ready");
      expect(heard).toEqual(["sonnet"]);
      expect(
        (await service.snapshot("p1"))?.configOptions.find((option) => option.id === "model")
          ?.current,
      ).toBe("sonnet");
    });
  });

  describe("the agent's questions", () => {
    const questionOf = (entries: readonly AcpEntry[]) =>
      entries.filter((entry) => entry.kind === "question").at(-1);

    test("the pane advertises forms, which is what keeps the agent's question tool", async () => {
      let advertised: unknown;
      const { service, options } = await harness(
        fakeAgent({ onInitialize: (capabilities) => (advertised = capabilities) }),
      );
      await service.open("p1", options);
      expect(advertised).toMatchObject({
        elicitation: { form: {} },
        terminal: false,
        fs: { readTextFile: false, writeTextFile: false },
      });
    });

    test("a question waits as a card, and the answer goes back to the agent", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      const asked = questionOf(entries);
      expect(asked).toMatchObject({
        kind: "question",
        message: "Which library?",
        fields: [
          {
            key: "q0",
            label: "Library",
            kind: "choice",
            options: [{ value: "zod" }, { value: "valibot" }],
          },
          { key: "q0_custom", label: "Other", kind: "text" },
        ],
      });
      expect(asked?.kind === "question" && asked.outcome).toBeUndefined();
      await service.answerQuestion("p1", asked?.id ?? "", {
        action: "accept",
        answers: { q0: "zod", q0_custom: "with a note" },
      });
      await eventually(service, () =>
        said(entries, 'reply:{"action":"accept","content":{"q0":"zod","q0_custom":"with a note"}}'),
      );
      expect(questionOf(entries)).toMatchObject({
        outcome: "answered",
        answers: { q0: "zod", q0_custom: "with a note" },
      });
    });

    test("declining tells the agent the user refused", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      await service.answerQuestion("p1", questionOf(entries)?.id ?? "", { action: "decline" });
      await eventually(service, () => said(entries, 'reply:{"action":"decline"}'));
      expect(questionOf(entries)).toMatchObject({ outcome: "declined" });
    });

    test("a wrong answer is refused while the question keeps waiting, so it can be corrected", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      const id = questionOf(entries)?.id ?? "";
      await expect(
        service.answerQuestion("p1", id, { action: "accept", answers: { q0: "ramda" } }),
      ).rejects.toThrow("not an option");
      await expect(
        service.answerQuestion("p1", id, { action: "accept", answers: { nope: "x" } }),
      ).rejects.toThrow("no field");
      expect(questionOf(entries)?.kind === "question" && questionOf(entries)?.outcome).toBeFalsy();
      await service.answerQuestion("p1", id, { action: "accept", answers: { q0: "valibot" } });
      await eventually(service, () =>
        said(entries, 'reply:{"action":"accept","content":{"q0":"valibot"}}'),
      );
      await expect(
        service.answerQuestion("p1", id, { action: "accept", answers: { q0: "zod" } }),
      ).rejects.toThrow("not waiting");
    });

    test("a message sent while a question waits declines it and runs as the next turn", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      await service.prompt("p1", "never mind, do this instead", [], []);
      expect(questionOf(entries)).toMatchObject({ outcome: "declined" });
      await eventually(service, () => said(entries, 'reply:{"action":"decline"}'));
      await eventually(service, () => said(entries, "hello world"));
      expect(
        entries.filter((entry) => entry.kind === "message" && entry.role === "user"),
      ).toHaveLength(2);
    });

    test("a message sent after the turn ended with a question still open declines it", async () => {
      const { service, entries, statuses, options } = await harness();
      await service.open("p1", options);
      await turn(service, "askend");
      await eventually(
        service,
        () => questionOf(entries) !== undefined && statuses.at(-1)?.state === "ready",
      );
      await service.prompt("p1", "open review tab", [], []);
      expect(questionOf(entries)).toMatchObject({ outcome: "declined" });
      await eventually(service, () => said(entries, 'reply:{"action":"decline"}'));
    });

    test("reopening refuses while a question outlives its turn, and leaves it open", async () => {
      const { service, entries, statuses, options } = await harness();
      await service.open("p1", options);
      await turn(service, "askend");
      await eventually(
        service,
        () => questionOf(entries) !== undefined && statuses.at(-1)?.state === "ready",
      );
      await expect(service.reopen("p1", { ...options, cards: false })).rejects.toThrow(
        "answer or dismiss",
      );
      expect(questionOf(entries)?.outcome).toBeUndefined();
    });

    test("stopping the turn ends a waiting question as cancelled", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      await service.cancel("p1");
      await eventually(service, () => said(entries, 'reply:{"action":"cancel"}'));
      expect(questionOf(entries)).toMatchObject({ outcome: "cancelled" });
    });

    test("restarting the session does not push the old conversation's question again", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "ask");
      await eventually(service, () => questionOf(entries) !== undefined);
      const before = entries.length;
      await service.restart("p1", options);
      expect(entries.slice(before).filter((entry) => entry.kind === "question")).toEqual([]);
    });

    test("a url request, or a form the pane cannot show, is declined without a card", async () => {
      const { service, entries, statuses, options } = await harness();
      await service.open("p1", options);
      await turn(service, "askurl");
      await eventually(service, () => said(entries, 'reply:{"action":"decline"}'));
      await eventually(service, () => statuses.at(-1)?.state === "ready");
      await turn(service, "askodd");
      await eventually(
        service,
        () =>
          messages(entries).filter((m) => m === 'agent:reply:{"action":"decline"}').length === 2,
      );
      expect(questionOf(entries)).toBeUndefined();
    });
  });

  test("cancel answers a waiting permission prompt as cancelled", async () => {
    const { service, entries, options } = await harness();
    await service.open("p1", options);
    await turn(service, "perm");
    await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
    await service.cancel("p1");
    await eventually(service, () => said(entries, "outcome:cancelled"));
  });

  test("a Claude chat tells the agent it can watch subagents", async () => {
    const advertised: unknown[] = [];
    const { service, options } = await harness(
      fakeAgent({ onInitialize: (capabilities) => advertised.push(capabilities) }),
    );
    await service.open("p1", options);
    expect(advertised).toHaveLength(1);
    expect(advertised[0]).toMatchObject({ elicitation: { form: {} }, subagents: {} });
  });

  test("a subagent the agent announces is kept apart from the chat's transcript", async () => {
    const answers: string[] = [];
    const { service, entries, options } = await harness(
      fakeAgent({ onChildAnswer: (outcome) => answers.push(outcome) }),
    );
    await service.open("p1", options);
    await turn(service, "subagent");
    await until(async () => (await service.subagent("p1", "child-1"))?.entries.length === 1);

    const snapshot = await service.snapshot("p1");
    expect(snapshot?.subagents).toEqual([
      {
        sessionId: "child-1",
        parentSessionId: "s1",
        title: "Find callers",
        description: "Looks for the callers",
        state: "running",
        cancellable: true,
        configOptions: [],
      },
    ]);
    const child = await service.subagent("p1", "child-1");
    expect(messages(child?.entries ?? [])).toEqual(["agent:child reply"]);
    // The chat shows none of the child's messages, and the child's question was cancelled, not shown.
    expect(said(entries, "child reply")).toBe(false);
    expect(entries.some((entry) => entry.kind === "permission")).toBe(false);
    expect(answers).toEqual(["cancelled"]);
    expect(await service.subagent("p1", "nobody")).toBeNull();
  });

  test("cancel reaches a subagent that advertised it and is refused for one that did not", async () => {
    const cancelled: string[] = [];
    const { service, options } = await harness(
      fakeAgent({ onCancel: (sessionId) => cancelled.push(sessionId) }),
    );
    await service.open("p1", options);
    await turn(service, "subagent");
    await turn(service, "subagent-plain");
    await until(async () => (await service.snapshot("p1"))?.subagents.length === 2);

    await service.cancelSubagent("p1", "child-1");
    await until(async () => cancelled.length === 1);
    expect(cancelled).toEqual(["child-1"]);
    await expect(service.cancelSubagent("p1", "child-2")).rejects.toThrow(
      "the subagent child-2 does not take a cancel",
    );
    expect(cancelled).toEqual(["child-1"]);
  });

  test("closing the chat ends its subagents", async () => {
    const { service, options } = await harness();
    const lists: AcpSubagent[][] = [];
    service.onSubagents((event) => lists.push(event.subagents));
    await service.open("p1", options);
    await turn(service, "subagent");
    await until(async () => lists.at(-1)?.length === 1);

    await service.close("p1");
    expect(lists.at(-1)).toEqual([]);
    expect(await service.subagent("p1", "child-1")).toBeNull();
  });

  describe("auto-continue", () => {
    /** Opens a pane on a store whose session was cut off mid-turn, and returns what the agent was sent. */
    async function reopen(stop: {
      autoContinue?: boolean;
      busyAtStop: boolean;
    }): Promise<string[]> {
      const first = await harness();
      await first.service.open("p1", first.options);
      await first.store.set("p1", {
        sessionId: "s1",
        host: "local",
        ...(stop.busyAtStop ? { busy: true as const } : {}),
      });
      const sent: string[] = [];
      const second = createAcpService({
        connect: fakeAgent({
          onPrompt: (blocks) => {
            for (const block of blocks) {
              const text = textBlock.safeParse(block);
              if (text.success) sent.push(text.data.text);
            }
          },
        }),
        hostFor: localHosts,
        store: first.store,
        log,
      });
      await second.open("p1", {
        ...first.options,
        ...(stop.autoContinue === undefined ? {} : { autoContinue: stop.autoContinue }),
      });
      await until(async () => (await second.snapshot("p1"))?.status.state === "ready");
      // The agent receives a prompt just after the open returns, so give it a moment to arrive.
      await new Promise((resolve) => setTimeout(resolve, 50));
      return sent;
    }

    test("sends continue when the stored turn was cut off", async () => {
      expect(await reopen({ autoContinue: true, busyAtStop: true })).toEqual(["continue"]);
    });

    test("sends nothing when the pane did not ask for it", async () => {
      expect(await reopen({ busyAtStop: true })).toEqual([]);
    });

    test("sends nothing when the last turn finished", async () => {
      expect(await reopen({ autoContinue: true, busyAtStop: false })).toEqual([]);
    });

    test("a finished turn leaves the record not busy", async () => {
      const { service, store, options } = await harness();
      await service.open("p1", options);
      await turn(service, "hello");
      await until(async () => (await service.snapshot("p1"))?.status.state === "ready");
      expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "local" });
    });
  });

  test("a new server loads the stored session and replays it", async () => {
    const first = await harness();
    await first.service.open("p1", first.options);
    const second = createAcpService({
      connect: fakeAgent(),
      hostFor: localHosts,
      store: first.store,
      log,
    });
    const pushed: string[] = [];
    const lists: number[] = [];
    second.onEntry(({ entry }) => pushed.push(entry.id));
    second.onEntries(({ entries }) => lists.push(entries.length));
    const snapshot = await second.open("p1", first.options);
    expect(snapshot.status).toMatchObject({ state: "ready", resumed: true, sessionId: "s1" });
    expect(pushed).toEqual([]);
    expect(lists).toEqual([0, 2]);
    expect(messages(snapshot.entries)).toEqual(["user:earlier", "agent:answer"]);
  });

  test("a new server keeps the session title when the agent does not replay it", async () => {
    const first = await harness();
    await first.service.open("p1", first.options);
    await turn(first.service, "title Fix the parser");
    await eventually(first.service, () => first.statuses.some((s) => s.title === "Fix the parser"));
    const second = createAcpService({
      connect: fakeAgent(),
      hostFor: localHosts,
      store: first.store,
      log,
    });
    const snapshot = await second.open("p1", first.options);
    expect(snapshot.status).toMatchObject({
      state: "ready",
      resumed: true,
      title: "Fix the parser",
    });
    expect(await first.store.get("p1")).toMatchObject({ sessionId: "s1", title: "Fix the parser" });
  });

  test("a title the agent replays on load replaces the stored one", async () => {
    const first = await harness();
    await first.service.open("p1", first.options);
    await turn(first.service, "title Fix the parser");
    await eventually(first.service, () => first.statuses.some((s) => s.title === "Fix the parser"));
    const second = createAcpService({
      connect: fakeAgent({ replayTitle: "Renamed by the agent" }),
      hostFor: localHosts,
      store: first.store,
      log,
    });
    const snapshot = await second.open("p1", first.options);
    expect(snapshot.status.title).toBe("Renamed by the agent");
    expect(await first.store.get("p1")).toMatchObject({ title: "Renamed by the agent" });
  });

  test("fork copies the chat's session and returns the copy", async () => {
    const forked: string[] = [];
    const h = await harness(fakeAgent({ forks: true, onFork: (id) => forked.push(id) }));
    await h.service.open("p1", h.options);
    await h.service.prompt("p1", "hi", [], []);
    for (let i = 0; i < 200 && (await h.service.snapshot("p1"))?.status.state !== "ready"; i++) {
      await new Promise((done) => setTimeout(done, 5));
    }
    const copy = await h.service.fork("p1");
    expect(copy).toEqual({ sessionId: "s1-fork", cwd: h.options.cwd });
    expect(forked).toEqual(["s1"]);
  });

  test("fork refuses an empty chat, which has no session on disk yet", async () => {
    const h = await harness(fakeAgent({ forks: true }));
    await h.service.open("p1", h.options);
    await expect(h.service.fork("p1")).rejects.toThrow("no messages");
  });

  test("an agent without fork refuses a fork", async () => {
    const h = await harness(fakeAgent());
    await h.service.open("p1", h.options);
    await expect(h.service.fork("p1")).rejects.toThrow("cannot fork");
  });

  test("an agent without loadSession starts a new session", async () => {
    const first = await harness(fakeAgent({ loadSession: false }));
    await first.store.set("p1", { sessionId: "old", host: "local" });
    const snapshot = await first.service.open("p1", first.options);
    expect(snapshot.status).toMatchObject({ state: "ready", resumed: false, sessionId: "s1" });
  });

  describe("a session belongs to the host that made it", () => {
    async function onHosts(...hostIds: string[]) {
      const dir = await scratch();
      const started: string[] = [];
      const agentFor = fakeAgent();
      const local = createLocalHost();
      const store = createSessionStore(join(dir, "sessions.json"), log);
      const service = createAcpService({
        connect: (backend, cwd, paneId, host, agent) => {
          started.push(`${paneId}`);
          return agentFor(backend, cwd, paneId, host, agent);
        },
        hostFor: async (hostId) => {
          if (!hostIds.includes(hostId)) throw new Error(`no host ${hostId}`);
          return { ...local, id: hostId };
        },
        store,
        log,
      });
      const options = (host?: string): AcpOpenOptions => ({
        workspaceId: "w1",
        cwd: dir,
        backend: null,
        ...(host === undefined ? {} : { host }),
      });
      return { service, store, started, options };
    }

    test("is remembered with its host when it starts", async () => {
      const { service, store, options } = await onHosts("troy");
      await service.open("p1", options("troy"));
      expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "troy" });
    });

    test("is not continued on another host, and no empty conversation takes its place", async () => {
      const { service, store, started, options } = await onHosts("troy");
      await store.set("p1", { sessionId: "s-nixos", host: "local" });
      const snapshot = await service.open("p1", options("troy"));
      expect(snapshot.status.state).toBe("error");
      expect(snapshot.status.error).toContain("was on host local");
      expect(snapshot.status.error).toContain("this workspace is on host troy");
      expect(started).toEqual([]);
      expect(await store.get("p1")).toEqual({ sessionId: "s-nixos", host: "local" });
    });

    test("a pane moved back to its host continues the conversation", async () => {
      const { service, store, options } = await onHosts("troy");
      await store.set("p1", { sessionId: "s-nixos", host: "local" });
      expect((await service.open("p1", options("troy"))).status.state).toBe("error");
      const back = await service.open("p1", options());
      expect(back.status).toMatchObject({ state: "ready", resumed: true });
    });

    test("a session made on a host is continued on that host", async () => {
      const { service, store, options } = await onHosts("troy");
      await store.set("p1", { sessionId: "s-troy", host: "troy" });
      const snapshot = await service.open("p1", options("troy"));
      expect(snapshot.status).toMatchObject({ state: "ready", resumed: true });
    });

    test("starting a new conversation replaces the one from the other host", async () => {
      const { service, store, options } = await onHosts("troy");
      await store.set("p1", { sessionId: "s-nixos", host: "local" });
      expect((await service.open("p1", options("troy"))).status.state).toBe("error");
      const fresh = await service.restart("p1", options("troy"));
      expect(fresh.status).toMatchObject({ state: "ready", resumed: false });
      expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "troy" });
    });

    test("a session with no host named belongs to this machine", async () => {
      const { service, store, options } = await onHosts();
      await service.open("p1", options());
      expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "local" });
    });
  });

  test("restart drops the stored session and starts a fresh one", async () => {
    const { service, store, options } = await harness();
    await service.open("p1", options);
    const snapshot = await service.restart("p1", options);
    expect(snapshot.status.resumed).toBe(false);
    expect(await store.get("p1")).toEqual({ sessionId: "s1", host: "local" });
  });

  test("an agent that lists sessions is marked and its sessions come newest first", async () => {
    const asked: (string | null | undefined)[] = [];
    const sessions = [
      { sessionId: "old", cwd: "/a", title: "Old chat", updatedAt: "2026-01-01T00:00:00Z" },
      { sessionId: "new", cwd: "/b", updatedAt: "2026-02-01T00:00:00Z" },
    ];
    const { service, options } = await harness(
      fakeAgent({ sessions, onList: (c) => asked.push(c) }),
    );
    const snapshot = await service.open("p1", options);
    expect(snapshot.status.canList).toBe(true);
    expect(await service.listSessions("p1")).toEqual([...sessions].reverse());
    expect(asked).toEqual([undefined]);
  });

  test("an agent that takes images in a prompt is marked", async () => {
    const withImages = await harness(fakeAgent({ images: true }));
    expect((await withImages.service.open("p1", withImages.options)).status.canImage).toBe(true);
    const without = await harness();
    expect((await without.service.open("p1", without.options)).status.canImage).toBe(false);
  });

  test("an image goes to an agent that takes images, as a block after the text, and shows in the transcript", async () => {
    const seen: unknown[][] = [];
    const { service, options } = await harness(
      fakeAgent({ images: true, onPrompt: (blocks) => seen.push([...blocks]) }),
    );
    await service.open("p1", options);
    const image: AcpImage = { mimeType: "image/png", data: "iVBORw0KGgo=" };
    await turn(service, "what is this", [], [image]);
    await eventually(service, () => seen.length > 0);
    expect(seen[0]).toEqual([
      { type: "text", text: "what is this" },
      { type: "image", ...image },
    ]);
  });

  test("an image shows in the user's message in the transcript", async () => {
    const { service, options } = await harness(fakeAgent({ images: true }));
    await service.open("p1", options);
    const image: AcpImage = { mimeType: "image/png", data: "iVBORw0KGgo=" };
    await turn(service, "what is this", [], [image]);
    const entries = (await service.snapshot("p1"))?.entries ?? [];
    expect(entries[0]).toMatchObject({ kind: "message", role: "user", images: [image] });
  });

  test("an image alone is a prompt: no empty text block", async () => {
    const seen: unknown[][] = [];
    const { service, options } = await harness(
      fakeAgent({ images: true, onPrompt: (blocks) => seen.push([...blocks]) }),
    );
    await service.open("p1", options);
    await turn(service, "", [], [{ mimeType: "image/png", data: "iVBORw0KGgo=" }]);
    await eventually(service, () => seen.length > 0);
    expect(seen[0]).toMatchObject([{ type: "image" }]);
  });

  test("an image for an agent that does not take images is refused and not sent", async () => {
    const seen: unknown[][] = [];
    const { service, options } = await harness(
      fakeAgent({ onPrompt: (blocks) => seen.push([...blocks]) }),
    );
    await service.open("p1", options);
    await expect(
      turn(service, "look", [], [{ mimeType: "image/png", data: "iVBORw0KGgo=" }]),
    ).rejects.toThrow("does not take images");
    expect(seen).toEqual([]);
    expect((await service.snapshot("p1"))?.entries).toEqual([]);
  });

  test("a prompt with no text and no image is refused", async () => {
    const { service, options } = await harness(fakeAgent({ images: true }));
    await service.open("p1", options);
    await expect(turn(service, "")).rejects.toThrow("empty");
  });

  test("an agent that cannot list has no history", async () => {
    const { service, options } = await harness();
    const snapshot = await service.open("p1", options);
    expect(snapshot.status.canList).toBe(false);
    expect(await service.listSessions("p1")).toEqual([]);
  });

  test("a pane with no stored session loads the one its config names, replays it and stores it", async () => {
    const { service, store, options } = await harness();
    const snapshot = await service.open("p1", { ...options, session: "chosen" });
    expect(snapshot.status).toMatchObject({ state: "ready", resumed: true, sessionId: "chosen" });
    expect(messages(snapshot.entries)).toEqual(["user:earlier", "agent:answer"]);
    expect(await store.get("p1")).toEqual({ sessionId: "chosen", host: "local" });
  });

  test("loading a session into a chat with no messages replays it and stores it", async () => {
    const { service, store, options } = await harness();
    await service.open("p1", options);
    const loaded = await service.load("p1", { ...options, session: "chosen" });
    expect(loaded.status).toMatchObject({ state: "ready", resumed: true, sessionId: "chosen" });
    expect(messages(loaded.entries)).toEqual(["user:earlier", "agent:answer"]);
    expect(await store.get("p1")).toEqual({ sessionId: "chosen", host: "local" });
  });

  test("a chat with messages is not replaced by a loaded session", async () => {
    const { service, options } = await harness();
    await service.open("p1", options);
    await turn(service, "hello");
    await expect(service.load("p1", { ...options, session: "chosen" })).rejects.toThrow(
      "has messages",
    );
    expect((await service.snapshot("p1"))?.status.sessionId).toBe("s1");
  });

  test("an agent that cannot load a session refuses the load", async () => {
    const { service, options } = await harness(fakeAgent({ loadSession: false }));
    await service.open("p1", options);
    await expect(service.load("p1", { ...options, session: "chosen" })).rejects.toThrow(
      "cannot load",
    );
  });

  test("close forgets the stored session", async () => {
    const { service, store, options } = await harness();
    await service.open("p1", options);
    await service.close("p1");
    expect(await store.get("p1")).toBeUndefined();
    expect(await service.snapshot("p1")).toBeNull();
  });

  test("a close announces the closed status after the entries it settles", async () => {
    const { service, entries, statuses, options } = await harness();
    await service.open("p1", options);
    await turn(service, "perm");
    await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
    const settled = entries.length;
    await service.close("p1");
    expect(entries.length).toBeGreaterThan(settled);
    expect(statuses.at(-1)?.state).toBe("closed");
  });

  test("a close while the session starts leaves nothing stored and ends in closed", async () => {
    const { service, store, statuses, options } = await harness();
    const starting = service.open("p1", options);
    await service.close("p1");
    await starting;
    expect(await store.get("p1")).toBeUndefined();
    expect(statuses.map((status) => status.state)).toEqual(["starting", "closed"]);
  });

  test("a mentioned file goes to the agent as a link beside the text", async () => {
    const { dir, service, entries, statuses, options } = await harness();
    await service.open("p1", options);
    await writeFile(join(dir, "notes.md"), "n");
    await turn(service, "blocks about @notes.md", [join(dir, "notes.md")]);
    await eventually(service, () => statuses.at(-1)?.state === "ready");
    expect(messages(entries)).toEqual([
      "user:blocks about @notes.md",
      `agent:blocks:text,link:notes.md:${pathToFileURL(join(dir, "notes.md")).href}`,
    ]);
  });

  test("a mention that is not a file refuses the prompt", async () => {
    const { dir, service, entries, statuses, options } = await harness();
    await service.open("p1", options);
    await expect(turn(service, "blocks", [dir])).rejects.toThrow("not a file");
    await expect(turn(service, "blocks", [join(dir, "missing.txt")])).rejects.toThrow("not a file");
    expect(entries).toEqual([]);
    expect(statuses.at(-1)?.state).toBe("ready");
  });

  test("a prompt before the session is open is refused", async () => {
    const { service } = await harness();
    await expect(service.prompt("nope", "hi", [], [])).rejects.toThrow("no agent session");
  });

  test("the connector is told which pane the agent belongs to", async () => {
    const seen: string[] = [];
    const connect: AgentConnector = (backend, cwd, paneId, host, agent) => {
      seen.push(paneId);
      return fakeAgent()(backend, cwd, paneId, host, agent);
    };
    const { service, options } = await harness(connect);
    await service.open("p1", options);
    expect(seen).toEqual(["p1"]);
  });

  test("an agent that ends its process leaves the session in error", async () => {
    let end: (reason: string) => void = () => undefined;
    const connect: AgentConnector = (backend, cwd, paneId, host, agent) => ({
      ...fakeAgent()(backend, cwd, paneId, host, agent),
      exited: new Promise<string>((resolve) => {
        end = resolve;
      }),
    });
    const { service, statuses, options } = await harness(connect);
    await service.open("p1", options);
    expect(statuses.at(-1)?.state).toBe("ready");
    end("boom");
    await eventually(service, () => statuses.at(-1)?.state === "error");
    expect((await service.snapshot("p1"))?.status).toMatchObject({ state: "error", error: "boom" });
  });

  describe("a message written while a turn runs", () => {
    const queued = async (service: AcpService): Promise<string[]> =>
      ((await service.snapshot("p1"))?.status.queued ?? []).map((item) => item.text);
    const userMessages = (entries: readonly AcpEntry[]): string[] =>
      messages(entries).filter((message) => message.startsWith("user:"));

    test("waits in the queue, then is sent when the turn ends", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "perm");
      await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
      await turn(service, "second");
      expect(await queued(service)).toEqual(["second"]);
      expect(userMessages(entries)).toEqual(["user:perm"]);
      const permission = entries.find((entry) => entry.kind === "permission");
      await service.answer("p1", permission?.id ?? "", "yes");
      await eventually(service, () => userMessages(entries).length === 2);
      expect(userMessages(entries)).toEqual(["user:perm", "user:second"]);
      await eventually(service, () => said(entries, "hello world"));
      expect(await queued(service)).toEqual([]);
    });

    test("can be taken back out of the queue", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "perm");
      await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
      await turn(service, "second");
      const [item] = (await service.snapshot("p1"))?.status.queued ?? [];
      await service.unqueue("p1", item?.id ?? "");
      expect(await queued(service)).toEqual([]);
      const permission = entries.find((entry) => entry.kind === "permission");
      await service.answer("p1", permission?.id ?? "", "yes");
      await eventually(service, () => said(entries, "outcome:yes"));
      expect(userMessages(entries)).toEqual(["user:perm"]);
    });

    test("send now stops the turn and sends that message next, ahead of the others", async () => {
      const { service, entries, options } = await harness();
      await service.open("p1", options);
      await turn(service, "perm");
      await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
      await turn(service, "first");
      await turn(service, "second");
      const second = (await service.snapshot("p1"))?.status.queued?.[1];
      await service.sendNow("p1", second?.id ?? "");
      await eventually(service, () => said(entries, "outcome:cancelled"));
      await eventually(service, () => userMessages(entries).length === 3);
      expect(userMessages(entries)).toEqual(["user:perm", "user:second", "user:first"]);
    });

    test("stopping the turn holds the queue until the user sends or releases a message", async () => {
      const { service, entries, statuses, options } = await harness();
      await service.open("p1", options);
      await turn(service, "perm");
      await eventually(service, () => entries.some((entry) => entry.kind === "permission"));
      await turn(service, "second");
      await service.cancel("p1");
      await eventually(service, () => statuses.at(-1)?.state === "ready");
      expect(await queued(service)).toEqual(["second"]);
      expect(userMessages(entries)).toEqual(["user:perm"]);
      const [item] = (await service.snapshot("p1"))?.status.queued ?? [];
      await service.sendNow("p1", item?.id ?? "");
      await eventually(service, () => userMessages(entries).length === 2);
      expect(await queued(service)).toEqual([]);
    });
  });

  test("passes the conformance suite directly and over the wire", async () => {
    const { service } = await harness();
    const failures = (results: Awaited<ReturnType<typeof runConformance>>) =>
      results
        .flatMap((result) => (result.ok ? [] : [`${result.name}: ${result.error}`]))
        .join("\n");
    expect(failures(await runConformance(acpConformance, service))).toBe("");
    const remote = remoteService<AcpService>(
      ACP_CONTRACT,
      serializingEndpoint(localEndpoint(ACP_CONTRACT, service)),
    );
    expect(failures(await runConformance(acpConformance, remote))).toBe("");
  });
});
