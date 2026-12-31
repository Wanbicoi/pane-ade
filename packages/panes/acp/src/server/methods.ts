import {
  HOST_CACHE_DIR,
  type Pane,
  PaneAdeError,
  resolveWirePath,
  type WorkspaceLookup,
} from "@pane-ade/sdk";
import type {
  AcpForkedSession,
  AcpOpenOptions,
  AcpService,
  AcpSnapshot,
} from "../shared/contract/index.ts";
import { type AcpPaneConfig, acpPaneConfigSchema } from "../shared/pane.ts";
import type { AcpLoadParams } from "../shared/params.ts";

type AcpWorkspaceLookup = Pick<WorkspaceLookup, "root" | "locate" | "host">;

interface AcpLayout {
  getPane(paneId: string): Promise<Pane | null>;
}

interface AcpApp {
  updatePane(paneId: string, patch: { config: unknown }): Promise<Pane | null>;
}

export interface AcpMethodDeps {
  workspaces: AcpWorkspaceLookup;
  layout: AcpLayout;
  app: AcpApp;
  acp: AcpService;
}

interface AcpMethods {
  open(workspaceId: string, paneId: string): Promise<AcpSnapshot>;
  restart(workspaceId: string, paneId: string): Promise<AcpSnapshot>;
  toggleCards(workspaceId: string, paneId: string): Promise<AcpSnapshot>;
  load(workspaceId: string, paneId: string, picked: AcpLoadParams): Promise<AcpSnapshot>;
  fork(workspaceId: string, paneId: string): Promise<AcpForkedSession>;
  dumpSnapshot(workspaceId: string, paneId: string): Promise<string>;
  setMode(paneId: string, modeId: string): Promise<void>;
  setConfigOption(paneId: string, configId: string, value: string | boolean): Promise<void>;
}

// @unit acp.methods Contribute the ACP handlers
// The client names a pane and its workspace; the server reads the pane's config
// and resolves the directory, so the client never sends a path or a command.
export function createAcpMethods(deps: AcpMethodDeps): AcpMethods {
  const { workspaces, layout, app, acp } = deps;

  /** The pane's config, with an earlier session's launch laid over it when one is picked. */
  async function paneConfig(
    paneId: string,
    picked?: AcpLoadParams,
  ): Promise<{ config: AcpPaneConfig }> {
    const pane = await layout.getPane(paneId);
    if (!pane) throw new PaneAdeError(`unknown pane ${paneId}`);
    const stored = acpPaneConfigSchema.safeParse(pane.config);
    if (!stored.success) {
      throw new PaneAdeError(`the config of pane ${paneId} is invalid: ${stored.error.message}`);
    }
    // A picked session replaces the launch the pane had: an agent or backend the row does not name is dropped.
    const { agent: _agent, backend: _backend, ...rest } = stored.data;
    const laid: unknown =
      picked === undefined
        ? stored.data
        : {
            ...rest,
            session: picked.session,
            cwd: picked.cwd,
            ...(picked.agent === undefined ? {} : { agent: picked.agent }),
            ...(picked.backend === undefined ? {} : { backend: picked.backend }),
          };
    const config = acpPaneConfigSchema.safeParse(laid);
    if (!config.success) {
      throw new PaneAdeError(`the config of pane ${paneId} is invalid: ${config.error.message}`);
    }
    return { config: config.data };
  }

  // @unit acp.open-options Resolve a pane's backend and working directory from its config
  // A config that does not parse is an error, not a default: a mistyped backend must not
  // quietly run the bundled agent in its place. A dock pane belongs to no workspace, so
  // the workspace comes from the client (the one the dock follows), not from the pane.
  async function openOptions(
    workspaceId: string,
    paneId: string,
    picked?: AcpLoadParams,
  ): Promise<AcpOpenOptions> {
    const { config } = await paneConfig(paneId, picked);
    const { agent, backend, cwd, session, options, autoContinue, cards } = config;
    const root = await workspaces.root(workspaceId);
    const wanted = cwd === undefined ? root : resolveWirePath(root, cwd);
    const located = await workspaces.locate(workspaceId, wanted);
    if (!located.ok) throw new PaneAdeError(`the agent's directory cannot be used: ${wanted}`);
    const host = await workspaces.host(workspaceId);
    return {
      workspaceId,
      host: host.id,
      cwd: located.path,
      ...(session === undefined ? {} : { session }),
      ...(agent === undefined ? {} : { agent }),
      ...(options === undefined ? {} : { options }),
      ...(autoContinue === undefined ? {} : { autoContinue }),
      ...(cards === undefined ? {} : { cards }),
      backend: backend ? { command: backend.command, args: backend.args, env: backend.env } : null,
    };
  }

  // @unit acp.remember-preferences Keep the options the user picked and the session it runs in the pane's config
  // The config is what a duplicate copies and a restart starts from, so a pick the session
  // holds but the config does not would be lost with the session. The picks are read back
  // from the session, since a model switch can move the effort levels too. The session id is
  // written too, so a card that kept the config can reopen this chat after the pane closes
  // (the close forgets the stored session). A duplicate drops it. A pane that is
  // gone, or whose config does not parse, is left alone. Picks of one pane run one after
  // another, each reading the config and the session afresh, so a quick second pick never
  // writes over the first with a config it read before that landed.
  const writing = new Map<string, Promise<void>>();
  function remember(paneId: string): Promise<void> {
    return queued(paneId, () => rememberNow(paneId));
  }

  /** Run a write of the pane's config after the ones before it, so none writes over another. */
  function queued(paneId: string, write: () => Promise<void>): Promise<void> {
    const run = (writing.get(paneId) ?? Promise.resolve()).catch(() => undefined).then(write);
    const tail = run.catch(() => undefined);
    writing.set(paneId, tail);
    void tail.then(() => {
      if (writing.get(paneId) === tail) writing.delete(paneId);
    });
    return run;
  }

  async function rememberNow(paneId: string): Promise<void> {
    const [pane, snapshot] = await Promise.all([layout.getPane(paneId), acp.snapshot(paneId)]);
    if (!pane || !snapshot) return;
    const config = acpPaneConfigSchema.safeParse(pane.config);
    if (!config.success) return;
    const saved = config.data.options ?? {};
    const held: Record<string, string | boolean> = Object.fromEntries(
      snapshot.configOptions.map((option) => [option.id, option.current]),
    );
    // A mode the agent offers without a config option is kept as the session's current mode.
    if (snapshot.modes && !snapshot.configOptions.some((option) => option.category === "mode")) {
      held.mode = snapshot.modes.current;
    }
    const next = { ...saved, ...held };
    // The session the pane runs, once it has one; a pane that has none yet keeps what it had.
    const session = snapshot.status.sessionId ?? config.data.session;
    const unchanged =
      session === config.data.session &&
      Object.keys(next).length === Object.keys(saved).length &&
      Object.entries(next).every(([id, value]) => saved[id] === value);
    if (unchanged) return;
    await app.updatePane(paneId, {
      config: {
        ...config.data,
        options: next,
        ...(session === undefined ? {} : { session }),
      },
    });
  }

  return {
    // @unit acp.method-set-mode Switch the agent's mode and keep it in the pane's config
    async setMode(paneId, modeId) {
      // @call acp.session-set-mode Switch the agent's mode
      await acp.setMode(paneId, modeId);
      // @call acp.remember-preferences Keep the pick in the pane's config
      await remember(paneId);
    },
    // @unit acp.method-set-config-option Set a session option and keep it in the pane's config
    async setConfigOption(paneId, configId, value) {
      // @call acp.session-set-config-option Set one of the session options the agent offered
      await acp.setConfigOption(paneId, configId, value);
      // @call acp.remember-preferences Keep the pick in the pane's config
      await remember(paneId);
    },
    // @unit acp.method-open Start the pane's agent session
    async open(workspaceId, paneId) {
      // @call acp.service-open Start the session, or return the one that runs
      const started = await acp.open(paneId, await openOptions(workspaceId, paneId));
      // @call acp.remember-preferences Keep the session the pane runs in its config
      await remember(paneId);
      return started;
    },
    // @unit acp.method-load Start an empty chat on an earlier session and keep it in the pane's config
    async load(workspaceId, paneId, picked) {
      // @call acp.service-load Start the earlier session in the pane
      const started = await acp.load(paneId, await openOptions(workspaceId, paneId, picked));
      const { config } = await paneConfig(paneId, picked);
      // @call acp.remember-preferences Keep the session the pane runs in its config
      await app.updatePane(paneId, { config });
      await remember(paneId);
      return started;
    },
    // @unit acp.method-fork Fork the pane's session; the client opens the copy in a new chat
    async fork(_workspaceId, paneId) {
      // @call acp.service-fork Fork the session the pane runs
      return acp.fork(paneId);
    },
    // @unit acp.method-restart Start the pane's agent session over
    async restart(workspaceId, paneId) {
      // @call acp.service-restart Forget the stored session and start a fresh one
      const started = await acp.restart(paneId, await openOptions(workspaceId, paneId));
      // @call acp.remember-preferences Keep the new session in the pane's config
      await remember(paneId);
      return started;
    },
    // @unit acp.ui-toggle Turn the chat's cards on or off, and continue the session with the change
    // The card tool and its rule reach the agent only when a session starts or loads, so the agent
    // is started again on the same session with the flipped value, and the pane's config takes it
    // once that start is under way. A refused start (the agent is mid-turn or waits on the user)
    // changes nothing.
    async toggleCards(workspaceId, paneId) {
      const { config } = await paneConfig(paneId);
      const cards = config.cards === false;
      // @call acp.service-reopen Start the agent again on the session it runs
      const started = await acp.reopen(paneId, {
        ...(await openOptions(workspaceId, paneId)),
        cards,
      });
      await queued(paneId, async () => {
        const now = await paneConfig(paneId);
        await app.updatePane(paneId, { config: { ...now.config, cards } });
      });
      // @call acp.remember-preferences Keep the session the pane runs in its config
      await remember(paneId);
      return started;
    },
    // @unit acp.method-dump-snapshot Write the pane's raw session snapshot to a file on the workspace's host
    // The file goes under the host's pane-ade cache, never into the workspace, so the
    // repository stays clean. Each call overwrites the pane's file with the session as it is now.
    async dumpSnapshot(workspaceId, paneId) {
      const snapshot = await acp.snapshot(paneId);
      if (!snapshot) throw new PaneAdeError(`no agent session for pane ${paneId}`);
      const host = await workspaces.host(workspaceId);
      const dir = `${host.home}/${HOST_CACHE_DIR}/acp-snapshots`;
      const path = `${dir}/${paneId}.json`;
      await host.fs.mkdir(dir, { recursive: true });
      await host.fs.writeFile(path, `${JSON.stringify(snapshot, null, 2)}\n`);
      return path;
    },
  };
}
