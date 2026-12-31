import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  type ClientApp,
  type ClientConnection,
  type CreateElicitationResponse,
  client,
  type McpServer,
  methods,
  type NewSessionRequest,
  PROTOCOL_VERSION,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SubagentUpdate,
} from "@agentclientprotocol/sdk";
import {
  McpOverAcpProvider,
  type McpServerAcpDeclaration,
  type McpServerRegistration,
  AGENT_METHODS as UNSTABLE_AGENT_METHODS,
  CLIENT_METHODS as UNSTABLE_CLIENT_METHODS,
} from "@agentclientprotocol/sdk/unstable";
import {
  errorMessage,
  type Host,
  isAbsoluteWirePath,
  LOCAL_HOST_ID,
  PaneAdeError,
} from "@pane-ade/sdk";
import { basename, extname } from "pathe";
import { z } from "zod";
import type {
  AcpAnswerValue,
  AcpCommand,
  AcpConfigOption,
  AcpConfigValue,
  AcpEntry,
  AcpForkedSession,
  AcpImage,
  AcpModes,
  AcpOpenOptions,
  AcpQuestionField,
  AcpQuestionReply,
  AcpSessionInfo,
  AcpSnapshot,
  AcpStatus,
  AcpSubagent,
  AcpSubagentSnapshot,
  AcpUsage,
} from "../shared/contract/index.ts";
import { DEFAULT_ACP_AGENT } from "../shared/pane.ts";
import { ACP_MAX_IMAGE_BYTES } from "../shared/params.ts";
import { UI_SERVER } from "../shared/ui-catalog.ts";
import type { AgentConnector, AgentLink } from "./backend.ts";
import { commandKind, skillsOnDisk } from "./command-kind.ts";
import { checkQuestionAnswers, parseQuestionForm } from "./elicitation.ts";
import { type AgentFiles, hostFiles } from "./files.ts";
import type { SessionStore } from "./store.ts";
import { SubagentModel } from "./subagents.ts";
import { Transcript } from "./transcript.ts";
import { UI_RULE, uiToolServer } from "./ui-tool.ts";

const IMAGE_TYPE_BY_EXTENSION: Readonly<Record<string, AcpImage["mimeType"]>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

function configValues(option: Extract<SessionConfigOption, { type: "select" }>): AcpConfigValue[] {
  const values: AcpConfigValue[] = [];
  for (const entry of option.options) {
    const offered = "group" in entry ? entry.options : [entry];
    for (const value of offered) {
      values.push({
        value: value.value,
        name: value.name,
        ...(value.description ? { description: value.description } : {}),
      });
    }
  }
  return values;
}

function configOption(option: SessionConfigOption): AcpConfigOption {
  const base = {
    id: option.id,
    name: option.name,
    ...(option.description ? { description: option.description } : {}),
    ...(option.category == null ? {} : { category: option.category }),
  };
  return option.type === "select"
    ? { ...base, type: "select", current: option.currentValue, values: configValues(option) }
    : { ...base, type: "boolean", current: option.currentValue };
}

/** A copy safe to hand out: the caller cannot reach the values the session keeps. */
function copyConfigOption(option: AcpConfigOption): AcpConfigOption {
  return option.type === "select"
    ? { ...option, values: option.values.map((value) => ({ ...value })) }
    : { ...option };
}

export interface SessionEvents {
  entry(entry: AcpEntry): void;
  status(status: AcpStatus): void;
  commands(commands: AcpCommand[]): void;
  modes(modes: AcpModes | null): void;
  configOptions(configOptions: AcpConfigOption[]): void;
  usage(usage: AcpUsage | null): void;
  entries(entries: AcpEntry[]): void;
  subagents(subagents: AcpSubagent[]): void;
  subagentEntry(sessionId: string, entry: AcpEntry): void;
}

interface SessionDeps {
  connect: AgentConnector;
  hostFor: (hostId: string) => Promise<Host>;
  store: SessionStore;
  events: SessionEvents;
  log(level: "info" | "warn" | "error", message: string): void;
}

interface PendingQuestion {
  fields: readonly AcpQuestionField[];
  resolve(response: CreateElicitationResponse): void;
}

export type SessionStart = { kind: "stored" } | { kind: "new" };

/** What a session's start or load carries for the cards: the tool's server and the rule. */
type CardsSetup = Pick<NewSessionRequest, "mcpServers" | "systemPrompt">;

interface CardCapabilities {
  mcpCapabilities?: Record<string, unknown> | null;
  sessionCapabilities?: Record<string, unknown> | null;
}

/** The unstable `mcpCapabilities.acp` the stable schema leaves out: the agent takes MCP servers over ACP. */
function takesMcpOverAcp(capabilities: CardCapabilities | undefined): boolean {
  return capabilities?.mcpCapabilities?.acp === true;
}

/** The card tool's server as a session server; it goes only to an agent that `takesMcpOverAcp`. */
const asSessionServer = (declaration: McpServerAcpDeclaration): McpServer =>
  // rules: TS-04 exception — the stable `McpServer` has no `acp` member, which the unstable MCP-over-ACP binding adds; remove when the stable schema includes it.
  declaration as unknown as McpServer;

/** The `mcp/message` params, which the stable client methods do not list. */
const mcpMessageParams = z.object({
  serverId: z.string(),
  requestId: z.string(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).nullish(),
  sessionId: z.string().nullish(),
  toolCallId: z.string().nullish(),
  _meta: z.record(z.string(), z.unknown()).nullish(),
});

const forkedId = z.object({ sessionId: z.string() });

/** What an interrupted turn is told once its session is loaded again. */
const AUTO_CONTINUE_TEXT = "continue";

/** The stable schema leaves out `sessionCapabilities.fork`, an unstable field an agent may still send. */
function canFork(capabilities: { sessionCapabilities?: object } | undefined): boolean {
  const sessions = capabilities?.sessionCapabilities;
  return sessions !== undefined && "fork" in sessions && sessions.fork != null;
}

// @unit acp.session One agent session for one pane: the ACP client, its transcript and its requests
// The session is the client side of ACP. The agent asks it to show a
// permission prompt and to ask the user a question; the session answers from the
// user and the disk. Once disposed it
// is silent: a restart or a close during startup must not let the old session
// write a status, an entry or a stored id over the new one.
export class AcpSession {
  private status: AcpStatus = { state: "starting", resumed: false };
  private readonly transcript = new Transcript();
  private link: AgentLink | undefined;
  private connection: ClientConnection | undefined;
  private sessionId: string | undefined;
  private commands: AcpCommand[] = [];
  private modes: AcpModes | null = null;
  private configOptions: AcpConfigOption[] = [];
  private usage: AcpUsage | null = null;
  private disposed = false;
  /** The agent is replaying a stored conversation: its entries go out together, not one by one. */
  private replaying = false;
  private readonly permissions = new Map<string, (answer: RequestPermissionResponse) => void>();
  private readonly questions = new Map<string, PendingQuestion>();
  private readonly subagents = new SubagentModel();
  private turn: Promise<void> | undefined;
  private queue: Array<{
    id: string;
    text: string;
    mentions: readonly string[];
    images: readonly AcpImage[];
  }> = [];
  /** Stop was pressed: the queue waits for the user instead of running on. */
  private queueHeld = false;
  /** Serves the card tool to the agent over this session's connection. */
  private readonly mcp = new McpOverAcpProvider();
  private uiServer: McpServerRegistration | undefined;
  private cards: CardsSetup = { mcpServers: [] };

  private readonly agentHost: Promise<Host>;
  private readonly agentFiles: Promise<AgentFiles>;

  constructor(
    private readonly paneId: string,
    private readonly options: AcpOpenOptions,
    private readonly deps: SessionDeps,
  ) {
    this.agentHost = deps.hostFor(options.host ?? LOCAL_HOST_ID);
    // NOTE: A host that cannot be reached is reported where it is used (the start, a file request);
    // this keeps the rejection from being reported twice as unhandled.
    this.agentHost.catch(() => undefined);
    this.agentFiles = this.agentHost.then(hostFiles);
    this.agentFiles.catch(() => undefined);
  }

  snapshot(): AcpSnapshot {
    return {
      status: { ...this.status },
      entries: this.transcript.list(),
      commands: this.commands.map((command) => ({ ...command })),
      modes: this.modes && {
        ...this.modes,
        available: this.modes.available.map((m) => ({ ...m })),
      },
      configOptions: this.configOptions.map(copyConfigOption),
      usage: this.usage && { ...this.usage },
      subagents: this.subagents.list(),
    };
  }

  /** The Claude adapter is the one agent that runs subagents this client can watch. */
  private runsClaude(): boolean {
    return this.options.backend == null && (this.options.agent ?? DEFAULT_ACP_AGENT) === "claude";
  }

  /** A subagent this session announced, with its transcript; undefined when it announced none by that id. */
  subagentSnapshot(sessionId: string): AcpSubagentSnapshot | undefined {
    return this.subagents.snapshot(sessionId);
  }

  private setStatus(next: Partial<AcpStatus> & Pick<AcpStatus, "state">): void {
    if (this.disposed) return;
    const { error: _previous, ...kept } = this.status;
    this.status = { ...kept, ...next };
    this.deps.events.status({ ...this.status });
  }

  private push(entry: AcpEntry | undefined): void {
    if (entry && !this.disposed && !this.replaying) this.deps.events.entry(entry);
  }

  // @unit acp.session-commands Keep the commands and skills the agent offers
  // The agent sends the whole list whenever it changes, so each one replaces the last.
  // ACP names no kind, so each is told apart as a skill, an MCP prompt or a command here.
  private async setCommands(
    offered: ReadonlyArray<{ name: string; description: string; input?: { hint: string } | null }>,
  ): Promise<void> {
    // @call acp.skills-on-disk Find the skills the user and project keep on disk
    const onDisk = await skillsOnDisk(await this.agentFiles, this.options.cwd, (path, error) =>
      this.deps.log("warn", `acp ${this.paneId}: skipped skill ${path}: ${errorMessage(error)}`),
    );
    if (this.disposed) return;
    this.commands = offered.map((command) => ({
      name: command.name,
      // @call acp.command-kind Tell a skill, an MCP prompt and a command apart
      kind: commandKind(command.name, onDisk),
      description: command.description,
      ...(command.input?.hint ? { hint: command.input.hint } : {}),
    }));
    this.deps.events.commands(this.commands.map((command) => ({ ...command })));
  }

  // @unit acp.session-modes Keep the modes the agent offers and the one it is in
  // A session's response names them when it starts; a later `current_mode_update` moves
  // the current one. An agent with fewer than two modes has nothing to choose.
  private setModes(
    state:
      | {
          currentModeId: string;
          availableModes: ReadonlyArray<{ id: string; name: string; description?: string | null }>;
        }
      | null
      | undefined,
  ): void {
    this.modes =
      state && state.availableModes.length > 0
        ? {
            current: state.currentModeId,
            available: state.availableModes.map((mode) => ({
              id: mode.id,
              name: mode.name,
              ...(mode.description ? { description: mode.description } : {}),
            })),
          }
        : null;
    this.announceModes();
  }

  // @unit acp.session-config-options Keep the session options the agent offers
  // The agent sends the whole list when it starts and whenever it changes: a model switch
  // can change what effort levels the next options offer, so a list replaces the last.
  private setConfigOptions(offered: readonly SessionConfigOption[] | null | undefined): void {
    this.configOptions = (offered ?? []).map(configOption);
    if (this.disposed) return;
    this.deps.events.configOptions(this.configOptions.map(copyConfigOption));
  }

  // @unit acp.session-usage Keep how much of the agent's context window is in use
  // The agent sends `usage_update` as a turn runs: tokens now and the window's size. A
  // new session starts with none, and an agent that never sends one leaves it empty.
  private setUsage(update: { used: number; size: number }): void {
    this.usage = { used: update.used, size: update.size };
    if (!this.disposed) this.deps.events.usage({ ...this.usage });
  }

  // @unit acp.session-title Keep the session's title in the status and with the stored session
  // The agent names the session with `session_info_update`: a string sets the
  // title, null clears it, and an update without a title leaves it as it was. The
  // title is written to the stored session, so a restarted pane shows it again.
  private setTitle(title: string | null | undefined): void {
    if (title === undefined || this.disposed) return;
    const next = title === null || title === "" ? undefined : title;
    if (this.status.title === next) return;
    const { title: _previous, ...kept } = this.status;
    this.status = next === undefined ? kept : { ...kept, title: next };
    this.deps.events.status({ ...this.status });
    // While a stored session replays, no session id is set yet; the write at the end of
    // start() keeps the title the replay left.
    const sessionId = this.sessionId;
    if (sessionId !== undefined && !this.replaying) {
      // @call acp.session-store Remember the title for the next start
      this.deps.store
        .set(this.paneId, {
          sessionId,
          host: this.options.host ?? LOCAL_HOST_ID,
          ...(next === undefined ? {} : { title: next }),
        })
        .catch((error: unknown) =>
          this.deps.log(
            "warn",
            `acp ${this.paneId}: could not store the title: ${errorMessage(error)}`,
          ),
        );
    }
  }

  private announceModes(): void {
    if (this.disposed) return;
    this.deps.events.modes(
      this.modes && { ...this.modes, available: this.modes.available.map((mode) => ({ ...mode })) },
    );
  }

  private moveToMode(modeId: string): void {
    if (this.modes === null) return;
    this.modes = { ...this.modes, current: modeId };
    this.announceModes();
  }

  private reset(): void {
    this.transcript.clear();
    if (!this.disposed) this.deps.events.entries([]);
  }

  // @unit acp.session-start Start the agent, then continue the stored session or open a new one
  async start(from: SessionStart): Promise<void> {
    this.setStatus({ state: "starting" });
    try {
      // NOTE: The stored session is read first: a conversation that lives on another host cannot be
      // continued here, and starting an empty one in its place would hide it.
      const hostId = this.options.host ?? LOCAL_HOST_ID;
      const stored = from.kind === "stored" ? await this.deps.store.get(this.paneId) : undefined;
      if (stored !== undefined && stored.host !== hostId) {
        this.lost(
          `this conversation was on host ${stored.host}, and this workspace is on host ${hostId}: start a new one here, or open it on host ${stored.host}`,
        );
        return;
      }
      // @call acp.spawn-backend Start the agent process
      const link = this.deps.connect(
        this.options.backend,
        this.options.cwd,
        this.paneId,
        this.agentHost,
        this.options.agent ?? DEFAULT_ACP_AGENT,
      );
      this.link = link;
      const connection = connectTo(this.buildClient(), link.target);
      this.connection = connection;
      const report = (error: unknown): void =>
        this.deps.log("error", `acp ${this.paneId}: ${errorMessage(error)}`);
      link.exited.then((reason) => this.lost(reason)).catch(report);
      connection.closed.then(() => this.lost("the agent closed the connection")).catch(report);
      const init = await connection.agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        // NOTE: `elicitation.form` is what keeps the agent's question tool: without it the adapter
        // takes the tool away. A form is a card in the transcript, so no url mode.
        clientCapabilities: {
          elicitation: { form: {} },
          // Only the Claude adapter announces subagents this client can watch (see `runsClaude`).
          ...(this.runsClaude() ? { subagents: {} } : {}),
        },
        clientInfo: { name: "pane-ade", version: "0.1.0" },
      });
      if (this.disposed) return;
      // @call acp.ui-rule Offer the card tool and its rule when the chat has cards on
      this.cards = this.cardsFor(connection, init.agentCapabilities);
      // NOTE: The config's session is only where a pane with none of its own begins; once the
      // pane has run, its stored session (the latest one) is the one to continue.
      const resumeId =
        from.kind === "stored" ? (stored?.sessionId ?? this.options.session) : undefined;
      const resumed = await this.resume(
        connection,
        resumeId,
        init.agentCapabilities?.loadSession,
        from.kind === "stored" ? stored?.title : undefined,
      );
      // @call acp.session-title Name a resumed session the agent did not replay a title for by its list entry
      if (resumed && this.status.title === undefined && this.sessionId !== undefined) {
        const listed = init.agentCapabilities?.sessionCapabilities?.list != null;
        const title = listed ? await this.listedTitle(connection, this.sessionId) : undefined;
        if (title !== undefined && !this.disposed) this.setTitle(title);
      }
      if (!resumed) await this.createSession(connection);
      if (this.disposed) return;
      // @call acp.session-apply-preferences Select the options the pane's config names
      await this.applyPreferences();
      if (this.disposed) return;
      const sessionId = this.sessionId;
      if (sessionId === undefined) throw new PaneAdeError("the agent returned no session");
      // @call acp.session-store Remember the session for the next start
      await this.remember("over");
      const agent = init.agentInfo?.title ?? init.agentInfo?.name;
      this.setStatus({
        state: "ready",
        sessionId,
        resumed,
        canList: init.agentCapabilities?.sessionCapabilities?.list != null,
        canImage: init.agentCapabilities?.promptCapabilities?.image === true,
        canFork: canFork(init.agentCapabilities),
        canCards: takesMcpOverAcp(init.agentCapabilities),
        ...(agent === undefined || agent === "" ? {} : { agent }),
      });
      // @call acp.session-auto-continue Pick up the turn the last stop cut off
      if (resumed && stored?.busy === true && this.options.autoContinue === true) {
        await this.continueCutOffTurn();
      }
    } catch (error) {
      this.lost(errorMessage(error));
    }
  }

  // @unit acp.session-auto-continue Send `continue` to a session whose turn the last stop cut off
  // The record holds `busy` from a turn's start to its end, so one still busy at the next start
  // means pane-ade went down mid-turn. The agent does not resume the turn itself; the prompt does.
  private continueCutOffTurn(): Promise<void> {
    return this.prompt(AUTO_CONTINUE_TEXT, [], []);
  }

  // @unit acp.session-remember Write the session record, with whether a turn is running
  private async remember(turn: "running" | "over"): Promise<void> {
    const sessionId = this.sessionId;
    if (sessionId === undefined) return;
    await this.deps.store.set(this.paneId, {
      sessionId,
      host: this.options.host ?? LOCAL_HOST_ID,
      ...(this.status.title === undefined ? {} : { title: this.status.title }),
      ...(turn === "running" ? { busy: true } : {}),
    });
  }

  private async resume(
    connection: ClientConnection,
    stored: string | undefined,
    canLoad: boolean | undefined,
    storedTitle: string | undefined,
  ): Promise<boolean> {
    if (stored === undefined || canLoad !== true) return false;
    // NOTE: The agent replays the whole conversation as updates, so the transcript starts empty.
    // The replay is one update per chunk, so clients get the finished transcript in one push.
    this.reset();
    this.replaying = true;
    // The title the session had last time shows until the agent replays its own, which
    // replaces it, or clears it. The status goes out with the ready state.
    if (storedTitle !== undefined) this.status = { ...this.status, title: storedTitle };
    try {
      const loaded = await connection.agent.request(methods.agent.session.load, {
        sessionId: stored,
        cwd: this.options.cwd,
        ...this.cards,
      });
      this.replaying = false;
      this.sessionId = stored;
      if (!this.disposed) this.deps.events.entries(this.transcript.list());
      // @call acp.session-modes Keep the modes the agent offers
      this.setModes(loaded.modes);
      // @call acp.session-config-options Keep the session options the agent offers
      this.setConfigOptions(loaded.configOptions);
      return true;
    } catch (error) {
      this.replaying = false;
      this.deps.log(
        "warn",
        `acp ${this.paneId}: could not load session, starting new: ${errorMessage(error)}`,
      );
      this.reset();
      // @call acp.session-title Clear the title the failed load left
      this.setTitle(null);
      return false;
    }
  }

  // @unit acp.session-apply-preferences Select the options the pane's config names
  // The model goes first because it decides which effort levels the agent offers next. A
  // value the agent does not offer, or one it already holds, is skipped; a refusal is logged,
  // never fatal, so a pane copied to another agent still starts.
  private async applyPreferences(): Promise<void> {
    const entries = Object.entries(this.options.options ?? {}).sort(
      ([a], [b]) => Number(b === "model") - Number(a === "model"),
    );
    for (const [id, value] of entries) await this.applyOption(id, value);
  }

  private async applyOption(id: string, value: string | boolean): Promise<void> {
    const option = this.configOptions.find((offered) => offered.id === id);
    if (option === undefined) {
      // A mode the agent offers without a config option is selected through its modes.
      if (id === "mode" && typeof value === "string") await this.applyMode(value);
      else this.skipped(id, String(value));
      return;
    }
    if (option.current === value) return;
    const fits =
      option.type === "select"
        ? typeof value === "string" && option.values.some((one) => one.value === value)
        : typeof value === "boolean";
    if (!fits) {
      this.skipped(id, String(value));
      return;
    }
    try {
      await this.setConfigOption(option.id, value);
    } catch (error) {
      this.deps.log(
        "warn",
        `acp ${this.paneId}: could not set ${id} ${String(value)}: ${errorMessage(error)}`,
      );
    }
  }

  private async applyMode(mode: string): Promise<void> {
    if (this.modes === null) return;
    if (!this.modes.available.some((one) => one.id === mode)) {
      this.skipped("mode", mode);
      return;
    }
    if (this.modes.current === mode) return;
    try {
      await this.setMode(mode);
    } catch (error) {
      this.deps.log(
        "warn",
        `acp ${this.paneId}: could not set mode ${mode}: ${errorMessage(error)}`,
      );
    }
  }

  private skipped(what: string, value: string): void {
    this.deps.log("info", `acp ${this.paneId}: the agent does not offer ${what} "${value}"`);
  }

  private async createSession(connection: ClientConnection): Promise<void> {
    const created = await connection.agent.request(methods.agent.session.new, {
      cwd: this.options.cwd,
      ...this.cards,
    });
    this.sessionId = created.sessionId;
    // @call acp.session-modes Keep the modes the agent offers
    this.setModes(created.modes);
    // @call acp.session-config-options Keep the session options the agent offers
    this.setConfigOptions(created.configOptions);
  }

  // @unit acp.ui-rule Offer the agent the card tool, and ask it to end reviews and decisions with a card
  // Both go with the session's start or load: the tool as an MCP server served over this
  // connection, the rule appended to the agent's own instructions. An agent that takes no MCP
  // server over ACP gets neither, so it is never told to use a tool it cannot reach; one that
  // cannot append to its instructions still gets the tool.
  private cardsFor(
    connection: ClientConnection,
    capabilities: CardCapabilities | undefined,
  ): CardsSetup {
    if (this.options.cards === false || !takesMcpOverAcp(capabilities)) return { mcpServers: [] };
    // @call acp.ui-tool Serve the card tool on this connection
    const tool = uiToolServer();
    this.uiServer = this.mcp.registerServer(connection.agent, {
      name: UI_SERVER,
      handler: tool.handler,
    });
    const appends = capabilities?.sessionCapabilities?.systemPrompt != null;
    return {
      mcpServers: [asSessionServer(this.uiServer.declaration)],
      ...(appends
        ? { systemPrompt: { mode: "append", content: [{ type: "text", text: UI_RULE }] } }
        : {}),
    };
  }

  private lost(reason: string): void {
    if (this.disposed || this.status.state === "error" || this.status.state === "closed") return;
    this.failPending();
    this.setStatus({
      state: "error",
      error: reason,
      ...(this.sessionId === undefined ? {} : { sessionId: this.sessionId }),
    });
    this.link?.dispose();
  }

  /** NOTE: Stop everything that waits on the user: nothing will answer it now. */
  private failPending(): void {
    for (const id of this.transcript.pendingPermissions()) this.settle(id, null);
    for (const id of [...this.questions.keys()])
      this.settleQuestion(id, "cancelled", { action: "cancel" });
  }

  // @unit acp.subagent-announce-session Take a subagent the agent announces, and keep what its session reports
  private announceSubagent(parentId: string, update: SubagentUpdate): void {
    // A session cannot be its own subagent; an announcement that names one is dropped.
    if (update.sessionId === parentId) return;
    // @call acp.subagent-announce Record the announcement
    this.subagents.announce(parentId, update);
    if (!this.disposed) this.deps.events.subagents(this.subagents.list());
  }

  private buildClient() {
    return (
      client({ name: "pane-ade" })
        .onNotification(methods.client.session.update, async ({ params }) => {
          if (params.update.sessionUpdate === "subagent_update") {
            this.announceSubagent(params.sessionId, params.update);
            return;
          }
          // A child's updates come on its own session id: they go to its transcript and to nothing else.
          if (this.subagents.isChild(params.sessionId)) {
            if (params.update.sessionUpdate === "config_option_update") {
              // @call acp.subagent-settings Keep the child's settings for the viewer
              this.subagents.setConfigOptions(
                params.sessionId,
                (params.update.configOptions ?? []).map(configOption),
              );
              if (!this.disposed) this.deps.events.subagents(this.subagents.list());
              return;
            }
            // @call acp.subagent-entry Apply the update to the child's transcript
            const entry = this.subagents.apply(params.sessionId, params.update);
            if (entry && !this.disposed) this.deps.events.subagentEntry(params.sessionId, entry);
            return;
          }
          if (params.update.sessionUpdate === "current_mode_update") {
            this.moveToMode(params.update.currentModeId);
            return;
          }
          if (params.update.sessionUpdate === "config_option_update") {
            // @call acp.session-config-options Keep the session options the agent offers
            this.setConfigOptions(params.update.configOptions);
            return;
          }
          if (params.update.sessionUpdate === "usage_update") {
            // @call acp.session-usage Keep the context usage
            this.setUsage(params.update);
            return;
          }
          if (params.update.sessionUpdate === "session_info_update") {
            // @call acp.session-title Keep the session's title
            this.setTitle(params.update.title);
            return;
          }
          if (params.update.sessionUpdate === "available_commands_update") {
            // @call acp.session-commands Keep the commands the agent offers
            await this.setCommands(params.update.availableCommands);
            return;
          }
          this.push(this.transcript.apply(params.update, (id) => this.subagents.isChild(id)));
        })
        .onRequest(methods.client.session.requestPermission, ({ params }) => {
          if (this.subagents.isChild(params.sessionId)) {
            // The viewer gives a subagent no answer, so the request is cancelled and never shown as the chat's.
            this.deps.log("warn", `acp ${this.paneId}: a subagent asked permission: cancelled`);
            return { outcome: { outcome: "cancelled" } };
          }
          // Showing a card changes nothing, so the card tool runs without asking the user.
          const allow = params.options.find((option) => option.kind === "allow_once");
          if (
            allow !== undefined &&
            this.transcript.isUiCall(params.toolCall.toolCallId, params.toolCall.title)
          ) {
            return { outcome: { outcome: "selected", optionId: allow.optionId } };
          }
          const id = `p:${randomUUID()}`;
          const options = params.options.map((option) => ({
            id: option.optionId,
            name: option.name,
            kind: option.kind,
          }));
          this.push(
            this.transcript.addPermission({
              id,
              title: params.toolCall.title ?? "Permission requested",
              options,
            }),
          );
          return new Promise<RequestPermissionResponse>((resolve) => {
            this.permissions.set(id, resolve);
          });
        })
        // @call acp.ui-tool The agent's calls to the card tool arrive on this connection
        .onRequest(UNSTABLE_CLIENT_METHODS.mcp_message, mcpMessageParams, this.mcp.handleRequest)
        // An elicitation names no session in ACP v1, so a subagent's question cannot be told apart
        // from the chat's here; it is shown as the chat's.
        .onRequest(methods.client.elicitation.create, ({ params }) =>
          // @call acp.ask-question Show the agent's question and wait for the user
          this.askQuestion(
            params.mode,
            params.message,
            params.mode === "form" ? params.requestedSchema : undefined,
          ),
        )
    );
  }

  // @unit acp.ask-question Show the agent's question as a card and wait for the user to answer it
  // The question tool and an MCP server's form both arrive as a form. A form the pane cannot
  // show (a field of an unknown kind, or the url mode it does not advertise) is declined, which
  // the agent treats as the user refusing, so it carries on or asks another way.
  private askQuestion(
    mode: string,
    message: unknown,
    requestedSchema: unknown,
  ): Promise<CreateElicitationResponse> {
    const fields = mode === "form" ? parseQuestionForm(requestedSchema) : null;
    if (fields === null || typeof message !== "string") {
      this.deps.log("warn", `acp ${this.paneId}: declined a ${mode} question it cannot show`);
      return Promise.resolve({ action: "decline" });
    }
    const id = `q:${randomUUID()}`;
    this.push(this.transcript.addQuestion({ id, message, fields }));
    return new Promise<CreateElicitationResponse>((resolve) => {
      this.questions.set(id, { fields, resolve });
    });
  }

  // @unit acp.answer-question Pass the user's answers, or their refusal, to the agent
  // The answers are checked against the form first, so a wrong one is an error the user
  // can correct while the question still waits.
  answerQuestion(entryId: string, reply: AcpQuestionReply): void {
    const pending = this.questions.get(entryId);
    if (!pending) throw new PaneAdeError("that question is not waiting for an answer");
    if (reply.action === "decline") {
      this.settleQuestion(entryId, "declined", { action: "decline" });
      return;
    }
    // @call acp.check-question-answers Check the answers against the form
    const { content, shown } = checkQuestionAnswers(pending.fields, reply.answers);
    this.settleQuestion(entryId, "answered", { action: "accept", content }, shown);
  }

  private settleQuestion(
    entryId: string,
    outcome: "answered" | "declined" | "cancelled",
    response: CreateElicitationResponse,
    shown?: Record<string, AcpAnswerValue>,
  ): void {
    const pending = this.questions.get(entryId);
    if (!pending) return;
    this.questions.delete(entryId);
    this.push(this.transcript.resolveQuestion(entryId, outcome, shown));
    pending.resolve(response);
  }

  // @unit acp.session-prompt Send the user's prompt, or queue it while a turn runs
  // A mentioned file goes to the agent as a link to read, not as its contents. It must be
  // a file inside the agent's directory, checked before anything is sent or shown.
  // While a turn runs the message joins the queue, so nothing is lost or sent over the turn.
  async prompt(
    text: string,
    mentions: readonly string[],
    images: readonly AcpImage[],
  ): Promise<void> {
    // @call acp.interrupt-question Decline the waiting question and end its turn
    if (this.questions.size > 0) await this.interruptForPrompt();
    if (this.status.state === "busy") {
      // NOTE: Refuse what could not be sent now, so a bad message is not queued to fail later.
      this.checkPrompt(text, images);
      await Promise.all(mentions.map((path) => this.mentionedFile(path)));
      this.queue.push({ id: `q:${randomUUID()}`, text, mentions, images });
      this.publishQueue();
      return;
    }
    await this.send(text, mentions, images);
  }

  private publishQueue(): void {
    this.setStatus({
      state: this.status.state,
      queued: this.queue.map(({ id, text, images }) => ({
        id,
        text: text === "" ? `${images.length} image${images.length === 1 ? "" : "s"}` : text,
      })),
    });
  }

  // @unit acp.session-unqueue Drop a message that waits in the queue
  unqueue(queuedId: string): void {
    const before = this.queue.length;
    this.queue = this.queue.filter((item) => item.id !== queuedId);
    if (this.queue.length !== before) this.publishQueue();
  }

  // @unit acp.session-send-now Stop the running turn and send a queued message as the next one
  // The message moves to the head of the queue and the queue is released, so the turn's
  // end sends it; a session that is idle (the queue was held by Stop) sends it at once.
  async sendNow(queuedId: string): Promise<void> {
    const item = this.queue.find((queued) => queued.id === queuedId);
    if (!item) return;
    this.queue = [item, ...this.queue.filter((queued) => queued !== item)];
    this.queueHeld = false;
    if (this.status.state === "busy") {
      const sessionId = this.sessionId;
      if (!this.connection || sessionId === undefined) return;
      for (const id of this.transcript.pendingPermissions()) this.settle(id, null);
      for (const id of [...this.questions.keys()]) {
        this.settleQuestion(id, "cancelled", { action: "cancel" });
      }
      await this.connection.agent.notify(methods.agent.session.cancel, { sessionId });
      return;
    }
    await this.drainQueue();
  }

  // @unit acp.drain-queue Send the next queued message once the turn has ended
  // Stop holds the queue; the next message the user sends releases it.
  private async drainQueue(): Promise<void> {
    if (this.disposed || this.queueHeld || this.status.state !== "ready") return;
    const next = this.queue.shift();
    if (!next) return;
    this.publishQueue();
    try {
      await this.send(next.text, next.mentions, next.images);
    } catch (error: unknown) {
      this.push(this.transcript.addText("error", errorMessage(error)));
    }
  }

  private checkPrompt(text: string, images: readonly AcpImage[]): void {
    if (images.length > 0 && this.status.canImage !== true) {
      throw new PaneAdeError("this agent does not take images");
    }
    if (text === "" && images.length === 0) throw new PaneAdeError("the prompt is empty");
  }

  private async send(
    text: string,
    mentions: readonly string[],
    images: readonly AcpImage[],
  ): Promise<void> {
    const connection = this.connection;
    const sessionId = this.sessionId;
    if (!connection || sessionId === undefined || this.status.state !== "ready") {
      throw new PaneAdeError("the agent session is not ready");
    }
    this.checkPrompt(text, images);
    const links = await Promise.all(mentions.map((path) => this.mentionedFile(path)));
    if (this.disposed || this.status.state !== "ready") {
      throw new PaneAdeError("the agent session is not ready");
    }
    this.queueHeld = false;
    this.push(this.transcript.startMessage("user", text, images));
    this.setStatus({ state: "busy", sessionId });
    // @call acp.session-remember Mark the turn as running, so a restart can tell it was cut off
    await this.remember("running");
    this.turn = connection.agent
      .request(methods.agent.session.prompt, {
        sessionId,
        prompt: [
          ...(text === "" ? [] : [{ type: "text" as const, text }]),
          ...images.map((image) => ({ type: "image" as const, ...image })),
          ...links,
        ],
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        this.push(this.transcript.addText("error", errorMessage(error)));
      })
      .finally(() => {
        if (this.status.state === "busy") this.setStatus({ state: "ready", sessionId });
        // @call acp.session-remember Mark the turn as over
        return this.remember("over");
      })
      .then(() => this.drainQueue())
      .catch((error: unknown) =>
        this.deps.log("error", `acp ${this.paneId}: ${errorMessage(error)}`),
      );
  }

  // @unit acp.interrupt-question Let a new message take over from a question nobody answered
  // The question is declined, so the transcript shows it was not answered, and a turn still
  // waiting on it is stopped; the message then runs as the next turn. A turn that already
  // ended (the agent asked and stopped) has nothing to stop, so only the decline is sent.
  private async interruptForPrompt(): Promise<void> {
    for (const id of [...this.questions.keys()]) {
      this.settleQuestion(id, "declined", { action: "decline" });
    }
    const sessionId = this.sessionId;
    const connection = this.connection;
    if (this.status.state !== "busy" || !connection || sessionId === undefined) return;
    await connection.agent.notify(methods.agent.session.cancel, { sessionId });
    await this.turn;
  }

  private async mentionedFile(
    path: string,
  ): Promise<{ type: "resource_link"; uri: string; name: string }> {
    const real = absolutePath(path);
    const info = await (await this.agentFiles).stat(real).catch(() => undefined);
    if (!info?.isFile) throw new PaneAdeError(`cannot attach ${path}: it is not a file`);
    return { type: "resource_link", uri: pathToFileURL(real).href, name: basename(real) };
  }

  // @unit acp.session-read-image Read an image file the transcript names
  // The transcript names images by absolute path; the bytes cross only for a type the pane
  // shows and a size a prompt may carry.
  async readImage(path: string): Promise<AcpImage> {
    const real = absolutePath(path);
    const mimeType = IMAGE_TYPE_BY_EXTENSION[extname(real).toLowerCase()];
    if (mimeType === undefined)
      throw new PaneAdeError(`${path} is not a png, jpeg, gif or webp image`);
    const files = await this.agentFiles;
    const info = await files.stat(real).catch(() => undefined);
    if (!info?.isFile) throw new PaneAdeError(`${path} is not a file`);
    if (info.size > ACP_MAX_IMAGE_BYTES) {
      throw new PaneAdeError(`${path} is larger than ${ACP_MAX_IMAGE_BYTES / 1024 / 1024} MB`);
    }
    return { mimeType, data: Buffer.from(await files.readBytes(real)).toString("base64") };
  }

  // @unit acp.session-cancel-subagent Ask a subagent to stop its work, when it advertised that it can be cancelled
  // Only the cancel is sent: the child is never prompted, loaded or resumed, and the chat's turn is untouched.
  async cancelSubagent(sessionId: string): Promise<void> {
    const connection = this.connection;
    if (!connection || this.status.state === "error" || this.status.state === "closed") {
      throw new PaneAdeError("the agent session is not running");
    }
    if (!this.subagents.cancellable(sessionId)) {
      throw new PaneAdeError(`the subagent ${sessionId} does not take a cancel`);
    }
    await connection.agent.notify(methods.agent.session.cancel, { sessionId });
  }

  async cancel(): Promise<void> {
    const sessionId = this.sessionId;
    if (!this.connection || sessionId === undefined) return;
    this.queueHeld = true;
    for (const id of this.transcript.pendingPermissions()) this.settle(id, null);
    for (const id of [...this.questions.keys()])
      this.settleQuestion(id, "cancelled", { action: "cancel" });
    await this.connection.agent.notify(methods.agent.session.cancel, { sessionId });
  }

  // @unit acp.session-set-mode Switch the agent to a mode it offered
  // The agent confirms with its own update, but the choice shows at once when it accepts.
  async setMode(modeId: string): Promise<void> {
    const connection = this.connection;
    const sessionId = this.sessionId;
    if (!connection || sessionId === undefined || this.status.state === "error") {
      throw new PaneAdeError("the agent session is not running");
    }
    if (!this.modes?.available.some((mode) => mode.id === modeId)) {
      throw new PaneAdeError(`the agent did not offer the mode "${modeId}"`);
    }
    await connection.agent.request(methods.agent.session.setMode, { sessionId, modeId });
    this.moveToMode(modeId);
  }

  // @unit acp.session-set-config-option Set one of the session options the agent offered
  // The response carries the whole list again, because a model switch can change the effort
  // levels the next options offer; the agent's own update carries the list when it changes one.
  async setConfigOption(configId: string, value: string | boolean): Promise<void> {
    const connection = this.connection;
    const sessionId = this.sessionId;
    if (!connection || sessionId === undefined || this.status.state === "error") {
      throw new PaneAdeError("the agent session is not running");
    }
    const option = this.configOptions.find((offered) => offered.id === configId);
    if (!option) throw new PaneAdeError(`the agent did not offer the option "${configId}"`);
    if (option.type === "boolean") {
      if (typeof value !== "boolean") {
        throw new PaneAdeError(`the option "${configId}" takes true or false`);
      }
    } else if (typeof value !== "string" || !option.values.some((one) => one.value === value)) {
      throw new PaneAdeError(`the option "${configId}" does not offer "${String(value)}"`);
    }
    const set = await connection.agent.request(methods.agent.session.setConfigOption, {
      sessionId,
      configId,
      ...(typeof value === "boolean" ? { type: "boolean" as const, value } : { value }),
    });
    this.setConfigOptions(set.configOptions);
  }

  /** The title the agent lists for one of its sessions; a failed list is logged and names nothing. */
  private async listedTitle(
    connection: ReturnType<typeof connectTo>,
    sessionId: string,
  ): Promise<string | undefined> {
    try {
      const listed = await connection.agent.request(methods.agent.session.list, {});
      const title = listed.sessions.find((info) => info.sessionId === sessionId)?.title;
      return title === undefined || title === null || title === "" ? undefined : title;
    } catch (error) {
      this.deps.log(
        "warn",
        `acp ${this.paneId}: could not read the session title: ${errorMessage(error)}`,
      );
      return undefined;
    }
  }

  // @unit acp.session-fork Fork the session into a new one the pane does not run
  async fork(): Promise<AcpForkedSession> {
    const connection = this.connection;
    const sessionId = this.sessionId;
    if (!connection || sessionId === undefined || this.status.canFork !== true) {
      throw new PaneAdeError("this agent cannot fork its session");
    }
    if (this.status.state !== "ready") {
      throw new PaneAdeError("the chat must be idle to fork its session");
    }
    // An agent writes a session to disk only once it has a message, so an empty chat has none to copy.
    if (this.transcript.list().length === 0) {
      throw new PaneAdeError("the chat has no messages to fork");
    }
    // Ask the agent for a copy of the session's history.
    const forked = await connection.agent.request(UNSTABLE_AGENT_METHODS.session_fork, {
      sessionId,
      cwd: this.options.cwd,
      mcpServers: [],
    });
    return { sessionId: forkedId.parse(forked).sessionId, cwd: this.options.cwd };
  }

  // @unit acp.session-list List the agent's earlier sessions, whatever directory they ran in
  // Newest first. Each carries its own directory, which is where it must be loaded from. An
  // agent that cannot list, or a session that is not running, has none.
  async listSessions(): Promise<AcpSessionInfo[]> {
    const connection = this.connection;
    if (!connection || this.status.canList !== true || this.status.state === "error") return [];
    const listed = await connection.agent.request(methods.agent.session.list, {});
    return listed.sessions
      .map((info) => ({
        sessionId: info.sessionId,
        cwd: info.cwd,
        ...(info.title != null && info.title !== "" ? { title: info.title } : {}),
        ...(info.updatedAt != null && info.updatedAt !== "" ? { updatedAt: info.updatedAt } : {}),
      }))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }

  // @unit acp.session-answer Answer a permission prompt with the user's choice
  // Only an option the agent offered, on a prompt still waiting, counts.
  answer(entryId: string, optionId: string | null): void {
    if (!this.permissions.has(entryId)) {
      throw new PaneAdeError("that permission prompt is not waiting for an answer");
    }
    if (optionId !== null && !this.transcript.offers(entryId, optionId)) {
      throw new PaneAdeError(`the agent did not offer the option "${optionId}"`);
    }
    this.settle(entryId, optionId);
  }

  private settle(entryId: string, optionId: string | null): void {
    const resolve = this.permissions.get(entryId);
    if (!resolve) return;
    this.permissions.delete(entryId);
    this.push(this.transcript.resolvePermission(entryId, optionId ?? "cancelled"));
    resolve(
      optionId === null
        ? { outcome: { outcome: "cancelled" } }
        : { outcome: { outcome: "selected", optionId } },
    );
  }

  // A discarded session is replaced by a new one for the same pane (a restart), so its
  // settlements must not reach the pane: they would put the old question back into the new
  // conversation. The agent still gets its answers, and the process is closed either way.
  dispose(options: { discard?: boolean } = {}): void {
    if (this.disposed) return;
    if (options.discard) this.disposed = true;
    this.failPending();
    this.disposed = true;
    this.link?.dispose();
    this.uiServer?.dispose().catch((error: unknown) => {
      this.deps.log(
        "warn",
        `acp ${this.paneId}: could not stop the card tool: ${errorMessage(error)}`,
      );
    });
    this.connection?.close();
    // @call acp.subagent-forget The chat's subagents end with its session
    this.subagents.clear();
    this.deps.events.subagents([]);
    this.status = { ...this.status, state: "closed" };
    // NOTE: Last, after the entries failPending settled: the agents pane clears the pane's rows on it.
    this.deps.events.status({ ...this.status });
  }
}

function absolutePath(path: string): string {
  if (!isAbsoluteWirePath(path)) throw new PaneAdeError(`path must be absolute: ${path}`);
  return path;
}

/** NOTE: `connect` has one overload per target, so a union has to be split first. */
function connectTo(app: ClientApp, target: AgentLink["target"]): ClientConnection {
  return "readable" in target ? app.connect(target) : app.connect(target);
}
