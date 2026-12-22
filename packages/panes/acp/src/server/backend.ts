import { dirname, join } from "node:path";
import { ReadableStream, WritableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { type AgentApp, ndJsonStream, type Stream } from "@agentclientprotocol/sdk";
import {
  errorMessage,
  HOST_STDERR_KEPT,
  type Host,
  isWindowsPath,
  LOCAL_HOST_ID,
} from "@pane-ade/sdk";
import { z } from "zod";
import type { AcpAgent, AcpBackend } from "../shared/contract/index.ts";
import { DEFAULT_ACP_AGENT } from "../shared/pane.ts";
import { downloadCodex } from "./codex-program.ts";

export interface AgentLink {
  target: Stream | AgentApp;
  exited: Promise<string>;
  dispose(): void;
}

/**
 * NOTE: Starts the agent on a host. `host` is a promise because reaching a host takes a moment, and
 * the link it returns is usable at once (what is written to it waits for the process).
 */
export type AgentConnector = (
  backend: AcpBackend | null,
  cwd: string,
  paneId: string,
  host: Promise<Host>,
  agent: AcpAgent,
) => AgentLink;

// @unit acp.agent-environment What pane-ade adds to the agent's environment: its own pane id, the server's bind and reachable addresses, then the backend's overrides
// The server's addresses are what the server gives its own children, so a shell the agent runs can
// call the server (`pane-ade ctl`) without a port of its own. PANE_ADE_URL is the address that
// shell can reach; PANE_ADE_HOST is the address the server binds, which a client may not reach.
/** @public Tested directly; `agentProcessOnHost` is the caller. */
export function agentEnvironment(
  paneId: string,
  overrides: Readonly<Record<string, string>>,
  inherited: Readonly<Record<string, string | undefined>> = {},
): Record<string, string> {
  const serverAddress: Record<string, string> = {};
  if (inherited.PANE_ADE_HOST !== undefined) serverAddress.PANE_ADE_HOST = inherited.PANE_ADE_HOST;
  if (inherited.PANE_ADE_PORT !== undefined) serverAddress.PANE_ADE_PORT = inherited.PANE_ADE_PORT;
  if (inherited.PANE_ADE_URL !== undefined) serverAddress.PANE_ADE_URL = inherited.PANE_ADE_URL;
  return { PANE_ADE: "1", PANE_ADE_PANE_ID: paneId, ...serverAddress, ...overrides };
}

/** Each adapter: the program's own command that runs it, the name another host installs it under, and the agent program it starts. */
const ADAPTERS: Record<
  AcpAgent,
  { command: string; installed: string; package: string; program: string; programVariable: string }
> = {
  claude: {
    command: "agent-claude",
    installed: "claude-agent-acp",
    package: "@agentclientprotocol/claude-agent-acp",
    program: "claude",
    programVariable: "CLAUDE_CODE_EXECUTABLE",
  },
  codex: {
    command: "agent-codex",
    installed: "codex-acp",
    package: "@agentclientprotocol/codex-acp",
    program: "codex",
    programVariable: "CODEX_PATH",
  },
};

const isCompiled = (): boolean => Bun.main.includes("$bunfs") || Bun.main.includes("~BUN");

/** The environment variable in which pane-ade tells a child how to start the program that started it. */
const SELF_VARIABLE = "PANE_ADE_SELF";

// @unit acp.bundled-backend Choose the adapter command this machine's host runs
// A source run starts the adapter package with the runtime that runs the server, and the adapter
// uses the agent program its own dependency pins. A compiled binary carries the adapter as one more
// command of itself (`<self> agent-claude`), and the agent program is the user's own (their login,
// their version) when they have one on the PATH, since a binary cannot carry the pinned copy. With
// no `codex` on the PATH the program downloads the one the adapter pins; Claude is the user's install.
async function bundledBackend(agent: AcpAgent): Promise<AcpBackend> {
  if (!isCompiled()) {
    const entry = fileURLToPath(import.meta.resolve(ADAPTERS[agent].package));
    return { command: process.execPath, args: [join(dirname(entry), "index.js")], env: {} };
  }
  const backend = selfBackend(agent);
  if (agent !== "codex" || ADAPTERS.codex.programVariable in backend.env) return backend;
  // @call acp.download-codex Fetch the codex the adapter pins
  return { ...backend, env: { CODEX_PATH: await downloadCodex() } };
}

/** @public Tested directly; `bundledBackend` is the caller when the program is compiled. */
export function selfBackend(agent: AcpAgent): AcpBackend {
  const [command, ...args] = z
    .array(z.string())
    .min(1)
    .parse(JSON.parse(process.env[SELF_VARIABLE] ?? "[]"));
  const { program, programVariable } = ADAPTERS[agent];
  const found = Bun.which(program);
  return {
    command: command ?? "",
    args: [...args, ADAPTERS[agent].command],
    env: found === null ? {} : { [programVariable]: found },
  };
}

function installedBackend(agent: AcpAgent): AcpBackend {
  return { command: ADAPTERS[agent].installed, args: [], env: {} };
}

/** Whether the host is Windows, which its home says: a wire path with a drive (`C:/Users/me`). */
const isWindowsHost = (host: Host): boolean => isWindowsPath(host.home);

/**
 * The agent program the host's user has on their login PATH, or a rejection that names the host.
 * A Windows host has no `sh`: `where.exe` lists every match, and the one a process can start is an
 * `.exe` (an npm install leaves a `.cmd` shim, which the adapter cannot spawn).
 */
async function hostProgram(host: Host, agent: AcpAgent): Promise<string> {
  const { program } = ADAPTERS[agent];
  const windows = isWindowsHost(host);
  const found = windows
    ? await host.exec.run("where.exe", [program])
    : await host.exec.run("sh", ["-c", `command -v ${program}`]);
  const lines = found.stdout.split(/\r?\n/).map((line) => line.trim());
  const path = windows
    ? (lines.find((line) => line.toLowerCase().endsWith(".exe")) ?? "")
    : (lines[0] ?? "");
  if (found.exitCode !== 0 || path === "") {
    throw new Error(
      `${program} is not on the login PATH of host ${host.id}: install ${agent === "claude" ? "Claude Code" : "Codex"} there`,
    );
  }
  return path;
}

// @unit acp.default-backend Choose what runs when the pane names no backend
// The one place the agent differs by host. The bundled adapter is a command of the program
// running here, so it serves this machine's host only. On any other host
// a chat runs the adapter that is part of the helper's own program (`<helper> agent-claude` or
// `agent-codex`), told to start the `claude` or `codex` the user has installed there. A host with
// no helper is asked for the adapter it has installed under its own name.
async function defaultBackend(host: Host, agent: AcpAgent): Promise<AcpBackend> {
  // @call acp.bundled-backend Run the adapter that is part of this program
  if (host.id === LOCAL_HOST_ID) return bundledBackend(agent);
  if (host.helper === null) return installedBackend(agent);
  const { command, programVariable } = ADAPTERS[agent];
  return {
    command: host.helper,
    args: [command],
    env: { [programVariable]: await hostProgram(host, agent) },
  };
}

/** @public The agent's process as plain byte streams, before they are framed as ACP messages. */
export interface AgentProcessStreams {
  input: WritableStream<Uint8Array>;
  output: ReadableStream<Uint8Array>;
  exited: Promise<string>;
  dispose(): void;
}

/** @public Exercised by the tests; starts with no inherited environment. */
export function agentProcessOnHost(
  host: Promise<Host>,
  backend: AcpBackend | null,
  cwd: string,
  paneId: string,
  agent: AcpAgent = DEFAULT_ACP_AGENT,
): AgentProcessStreams {
  return agentProcessWith({ host, backend, cwd, paneId, agent, inherited: {} });
}

/** What the agent process starts from; `inherited` is the server's own environment, which only the listen address is taken from. */
interface AgentProcessRequest {
  host: Promise<Host>;
  backend: AcpBackend | null;
  cwd: string;
  paneId: string;
  agent: AcpAgent;
  inherited: Readonly<Record<string, string | undefined>>;
}

// @unit acp.agent-process-on-host Start the agent process on a host as byte streams
// Everything about the agent is the host's, this machine's included: the program is found on the
// host, runs as the host's user with the host's environment (only the pane's markers are added),
// and in a directory on it. The streams are usable before the process exists: what is written waits for
// it, and what it says is queued for whoever reads. A host that cannot be reached, or a
// program that is not there, ends `exited` with the reason.
/** @public Exercised by the tests; `agentProcessOnHost` and `spawnBackend` pass it the environment they run with. */
export function agentProcessWith(request: AgentProcessRequest): AgentProcessStreams {
  const { host, backend, cwd, paneId, agent, inherited } = request;
  // NOTE: Named once the host is reached; until then the backend's own name is what is reported.
  let command = backend?.command ?? installedBackend(agent).command;
  let output!: ReadableStreamDefaultController<Uint8Array>;
  // NOTE: The reader may close the output first (the connection cancels it when it ends); the host's
  // data and exit callbacks still fire after that, and touching a closed controller throws
  // inside them, an unhandled rejection that ends the whole agent service.
  let ended = false;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      output = controller;
    },
    cancel() {
      ended = true;
    },
  });
  const endOutput = (): void => {
    if (ended) return;
    ended = true;
    output.close();
  };
  let stderr = "";
  const decoder = new TextDecoder();
  let resolveExit: (reason: string) => void = () => undefined;
  const exited = new Promise<string>((resolve) => {
    resolveExit = resolve;
  });

  const started = host.then(async (reached) => {
    // @call acp.default-backend Choose what runs when the pane names no backend
    const chosen = backend ?? (await defaultBackend(reached, agent));
    command = chosen.command;
    return reached.exec.spawn({
      command: chosen.command,
      args: chosen.args,
      cwd,
      // @call acp.agent-environment Give the agent its own pane id
      env: agentEnvironment(paneId, chosen.env, inherited),
      onData: (bytes) => {
        if (!ended) output.enqueue(bytes);
      },
      onStderr: (bytes) => {
        stderr = `${stderr}${decoder.decode(bytes, { stream: true })}`.slice(-HOST_STDERR_KEPT);
      },
      onExit: (exit) => {
        endOutput();
        const detail = stderr.trim() === "" ? "" : `: ${stderr.trim()}`;
        resolveExit(`${command} exited (${exit.signal ?? exit.code})${detail}`);
      },
    });
  });
  started.catch((error: unknown) => {
    endOutput();
    resolveExit(`could not start ${command}: ${errorMessage(error)}`);
  });

  const input = new WritableStream<Uint8Array>({
    async write(chunk) {
      (await started).write(chunk);
    },
    async close() {
      (await started).close();
    },
  });
  return {
    input,
    output: readable,
    exited,
    dispose: () =>
      void started.then(
        (process) => process.kill(),
        () => undefined,
      ),
  };
}

// @unit acp.spawn-backend Start the agent process on its host and wrap its stdio as an ACP stream
// A failed start (a missing program, a host that cannot be reached) ends `exited` with the
// reason, so the session reports it instead of waiting on a stream that never opens.
export const spawnBackend: AgentConnector = (backend, cwd, paneId, host, agent) => {
  // @call acp.agent-process-on-host Start the process on the host
  const agentProcess = agentProcessWith({
    host,
    backend,
    cwd,
    paneId,
    agent,
    inherited: process.env,
  });
  return {
    target: ndJsonStream(agentProcess.input, agentProcess.output),
    exited: agentProcess.exited,
    dispose: agentProcess.dispose,
  };
};
