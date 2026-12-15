import { z } from "zod";
import {
  HOST_CONNECTION_LOST,
  type Host,
  type HostCommandResult,
  type HostDirEntry,
  type HostId,
  type HostProcess,
  type HostSpawnOptions,
  type HostStat,
  type HostWatch,
  type HostWatchOptions,
} from "./host.ts";

/*
 * NOTE: A host over a stream. A pane process, and a helper on another machine, cannot
 * be handed a `Host`, so a host is also a message exchange: one call per file or
 * command operation, one reply. Everything survives JSON: bytes travel as base64
 * and a failure as its Node `code` and message, so "missing" and "permission"
 * read the same on the far side of the wire.
 *
 * A process that keeps running adds a second direction: the host sends events
 * (output, exit) for the process id the caller chose, and the caller sends calls
 * (write, resize, kill) for it. A directory watch is the same shape: the caller names it,
 * the host sends an event for each change and one when the watch ends on its own. A link that
 * carries events can start processes and watches; one that does not can still read files and
 * run commands to completion.
 */

const dirEntrySchema = z.object({
  name: z.string(),
  isDirectory: z.boolean(),
  isFile: z.boolean(),
  isSymlink: z.boolean(),
});

const statSchema = z.object({
  size: z.number(),
  mtimeMs: z.number(),
  isDirectory: z.boolean(),
  isFile: z.boolean(),
  isSymlink: z.boolean(),
});

const commandResultSchema = z.object({
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number().nullable(),
});

const envSchema = z.record(z.string(), z.string().nullable());

/** What a call asks of a host. A `null` environment entry removes the variable. */
export const hostCallSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("home") }),
  z.object({ op: z.literal("shell") }),
  z.object({ op: z.literal("helper") }),
  z.object({ op: z.literal("ripgrep") }),
  z.object({ op: z.literal("readdir"), path: z.string() }),
  z.object({ op: z.literal("stat"), path: z.string() }),
  z.object({ op: z.literal("lstat"), path: z.string() }),
  z.object({ op: z.literal("realpath"), path: z.string() }),
  z.object({ op: z.literal("readFile"), path: z.string() }),
  z.object({ op: z.literal("writeFile"), path: z.string(), base64: z.string() }),
  z.object({ op: z.literal("mkdir"), path: z.string(), recursive: z.boolean().optional() }),
  z.object({ op: z.literal("rename"), from: z.string(), to: z.string() }),
  z.object({
    op: z.literal("run"),
    command: z.string(),
    args: z.array(z.string()),
    cwd: z.string().optional(),
    env: envSchema.optional(),
    timeoutMs: z.number().optional(),
    maxOutputBytes: z.number().optional(),
  }),
  z.object({
    op: z.literal("spawn"),
    processId: z.string(),
    command: z.string(),
    args: z.array(z.string()),
    cwd: z.string().optional(),
    env: envSchema.optional(),
    pty: z.object({ cols: z.number(), rows: z.number(), name: z.string().optional() }).optional(),
  }),
  z.object({ op: z.literal("write"), processId: z.string(), base64: z.string() }),
  z.object({
    op: z.literal("resize"),
    processId: z.string(),
    cols: z.number(),
    rows: z.number(),
  }),
  z.object({ op: z.literal("kill"), processId: z.string() }),
  z.object({ op: z.literal("close"), processId: z.string() }),
  z.object({ op: z.literal("watch"), watchId: z.string(), path: z.string() }),
  z.object({ op: z.literal("unwatch"), watchId: z.string() }),
]);

/** What a host answers: the value, or the failure with the Node `code` when it had one. */
export const hostReplySchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), message: z.string(), code: z.string().optional() }),
]);

/**
 * What a host says without being asked: a running process's output or its end, and a watched
 * directory's changes or the end of its watch.
 */
export const hostEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("data"), processId: z.string(), base64: z.string() }),
  z.object({ event: z.literal("stderr"), processId: z.string(), base64: z.string() }),
  z.object({
    event: z.literal("exit"),
    processId: z.string(),
    code: z.number().nullable(),
    signal: z.string().nullable(),
  }),
  z.object({ event: z.literal("changed"), watchId: z.string(), name: z.string().nullable() }),
  z.object({ event: z.literal("watchEnded"), watchId: z.string(), message: z.string() }),
]);

export type HostCall = z.infer<typeof hostCallSchema>;
export type HostReply = z.infer<typeof hostReplySchema>;
export type HostEvent = z.infer<typeof hostEventSchema>;

// NOTE: `btoa` and `atob` exist in a browser and in Bun alike, so this file stays free of Node APIs.
const BASE64_CHUNK = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

function failureOf(error: unknown): HostReply {
  const message = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  return { ok: false, message, ...(code === undefined ? {} : { code }) };
}

function envOf(
  env: Readonly<Record<string, string | null>> | undefined,
): Record<string, string | undefined> | undefined {
  if (!env) return undefined;
  return Object.fromEntries(Object.entries(env).map(([key, value]) => [key, value ?? undefined]));
}

async function answer(host: Host, call: HostCall, signal?: AbortSignal): Promise<unknown> {
  switch (call.op) {
    case "home":
      return host.home;
    case "shell":
      return host.shell;
    case "helper":
      return host.helper;
    case "ripgrep":
      return host.ripgrep;
    case "readdir":
      return host.fs.readdir(call.path);
    case "stat":
      return host.fs.stat(call.path);
    case "lstat":
      return host.fs.lstat(call.path);
    case "realpath":
      return host.fs.realpath(call.path);
    case "readFile":
      return toBase64(await host.fs.readFile(call.path));
    case "writeFile":
      await host.fs.writeFile(call.path, fromBase64(call.base64));
      return null;
    case "rename":
      await host.fs.rename(call.from, call.to);
      return null;
    case "mkdir":
      await host.fs.mkdir(
        call.path,
        call.recursive === undefined ? {} : { recursive: call.recursive },
      );
      return null;
    case "run": {
      const env = envOf(call.env);
      return host.exec.run(call.command, call.args, {
        ...(call.cwd === undefined ? {} : { cwd: call.cwd }),
        ...(env === undefined ? {} : { env }),
        ...(call.timeoutMs === undefined ? {} : { timeoutMs: call.timeoutMs }),
        ...(call.maxOutputBytes === undefined ? {} : { maxOutputBytes: call.maxOutputBytes }),
        ...(signal === undefined ? {} : { signal }),
      });
    }
    case "spawn":
    case "write":
    case "resize":
    case "kill":
    case "close":
      throw new Error("a running process needs a connection that carries events");
    case "watch":
    case "unwatch":
      throw new Error("a watch needs a connection that carries events");
  }
}

// @unit core.serve-host-call Answer one host call from a host
// A failure is a reply, not a throw, so it crosses the wire with its code. A call
// about a running process is refused: only a connection that carries events,
// `createHostServer`, can own one. A command still running when `signal` fires
// is stopped, so a caller that went away leaves nothing behind.
export async function serveHostCall(
  host: Host,
  call: HostCall,
  signal?: AbortSignal,
): Promise<HostReply> {
  try {
    return { ok: true, value: await answer(host, call, signal) };
  } catch (error) {
    return failureOf(error);
  }
}

/** @public One connection's side of a host, returned by `createHostServer`. */
export interface HostServer {
  call(call: HostCall): Promise<HostReply>;
  /** Stops every process this connection started: nobody is left to read them. */
  dispose(): void;
}

// @unit core.create-host-server Serve a host to one connection, owning the processes and watches it starts
// The caller names each process and each watch, so it can attach its handlers before the
// first byte of output or the first change. Closing the connection kills what is left and
// stops the watches, so a lost link never leaves a shell running or an inotify watch open
// on the host.
export function createHostServer(host: Host, emit: (event: HostEvent) => void): HostServer {
  const processes = new Map<string, HostProcess>();
  const watches = new Map<string, HostWatch>();
  /** Processes that ended before their start call returned, so they are never registered. */
  const endedEarly = new Set<string>();
  /** Fires when the connection ends, to stop the commands it still has running. */
  const ended = new AbortController();

  const spawn = async (call: Extract<HostCall, { op: "spawn" }>): Promise<HostReply> => {
    if (processes.has(call.processId)) {
      return { ok: false, message: `process ${call.processId} already exists` };
    }
    const env = envOf(call.env);
    try {
      const options: HostSpawnOptions = {
        command: call.command,
        args: call.args,
        ...(call.cwd === undefined ? {} : { cwd: call.cwd }),
        ...(env === undefined ? {} : { env }),
        ...(call.pty === undefined ? {} : { pty: call.pty }),
        onData: (bytes) =>
          emit({ event: "data", processId: call.processId, base64: toBase64(bytes) }),
        onStderr: (bytes) =>
          emit({ event: "stderr", processId: call.processId, base64: toBase64(bytes) }),
        onExit: (exit) => {
          if (!processes.delete(call.processId)) endedEarly.add(call.processId);
          emit({ event: "exit", processId: call.processId, code: exit.code, signal: exit.signal });
        },
      };
      const started = await host.exec.spawn(options);
      // NOTE: A process that died at once has already said so; keeping it would leak its entry.
      if (!endedEarly.delete(call.processId)) processes.set(call.processId, started);
      return { ok: true, value: { pid: started.pid } };
    } catch (error) {
      return failureOf(error);
    }
  };

  const watch = async (call: Extract<HostCall, { op: "watch" }>): Promise<HostReply> => {
    if (watches.has(call.watchId)) {
      return { ok: false, message: `watch ${call.watchId} already exists` };
    }
    try {
      const options: HostWatchOptions = {
        onChange: (name) => emit({ event: "changed", watchId: call.watchId, name }),
        onEnd: (reason) => {
          watches.delete(call.watchId);
          emit({ event: "watchEnded", watchId: call.watchId, message: reason.message });
        },
      };
      watches.set(call.watchId, await host.fs.watch(call.path, options));
      return { ok: true, value: null };
    } catch (error) {
      return failureOf(error);
    }
  };

  const unwatch = async (watchId: string): Promise<HostReply> => {
    const watching = watches.get(watchId);
    watches.delete(watchId);
    try {
      await watching?.close();
      return { ok: true, value: null };
    } catch (error) {
      return failureOf(error);
    }
  };

  const onProcess = (processId: string, act: (proc: HostProcess) => void): HostReply => {
    const proc = processes.get(processId);
    if (!proc) return { ok: false, message: `no running process ${processId}` };
    try {
      act(proc);
      return { ok: true, value: null };
    } catch (error) {
      return failureOf(error);
    }
  };

  return {
    async call(call) {
      switch (call.op) {
        case "spawn":
          return spawn(call);
        case "write":
          return onProcess(call.processId, (proc) => proc.write(fromBase64(call.base64)));
        case "resize":
          return onProcess(call.processId, (proc) => proc.resize(call.cols, call.rows));
        case "kill":
          return onProcess(call.processId, (proc) => proc.kill());
        case "close":
          return onProcess(call.processId, (proc) => proc.close());
        case "watch":
          return watch(call);
        case "unwatch":
          return unwatch(call.watchId);
        default:
          return serveHostCall(host, call, ended.signal);
      }
    },
    dispose() {
      ended.abort();
      for (const proc of processes.values()) {
        try {
          proc.kill();
        } catch {}
      }
      processes.clear();
      for (const watching of watches.values()) {
        try {
          void Promise.resolve(watching.close()).catch(() => undefined);
        } catch {}
      }
      watches.clear();
    },
  };
}

export type HostCaller = (call: HostCall) => Promise<HostReply>;

/**
 * A way to reach a host somewhere else. `onEvent` is present when the link also
 * carries what the host says on its own; a link without it cannot start processes.
 * @public A transport implements it.
 */
export interface HostLink {
  call: HostCaller;
  onEvent?: (handler: (event: HostEvent) => void) => () => void;
  /**
   * Says once, with the reason, that the link is gone and will never answer. A handler added
   * after that is called at once. A link without it never reports a loss, so a process on it
   * stays running as far as its caller can tell.
   */
  onClose?: (handler: (reason: Error) => void) => () => void;
}

async function ask<T>(link: HostLink, call: HostCall, schema: z.ZodType<T>): Promise<T> {
  const reply = hostReplySchema.parse(await link.call(call));
  if (!reply.ok) {
    throw Object.assign(
      new Error(reply.message),
      reply.code === undefined ? {} : { code: reply.code },
    );
  }
  return schema.parse(reply.value);
}

const spawnResultSchema = z.object({ pid: z.number().nullable() });

// @unit core.create-remote-host Build a host that sends every operation as a call
// The home directory, the shell, the helper path and the ripgrep path are asked once, here, because `Host.home` and
// `Host.shell` are plain values.
// A running process is a process id this side chose: its events are routed to the
// handlers given at spawn, and `write`, `resize`, `kill` and `close` are calls. A watch is
// the same, by a watch id.
// When the link says it is gone, every running process ends with `HOST_CONNECTION_LOST`
// (once, whatever arrives after), every watch ends with the link's reason, and every later
// call fails with it.
/** @public A transport builds a host from its link. */
export async function createRemoteHost(id: HostId, link: HostLink | HostCaller): Promise<Host> {
  const raw: HostLink = typeof link === "function" ? { call: link } : link;
  let lost: Error | null = null;
  const wire: HostLink = {
    ...raw,
    call: (call) => (lost ? Promise.reject(lost) : raw.call(call)),
  };
  const running = new Map<string, HostSpawnOptions>();
  const watching = new Map<string, HostWatchOptions>();
  raw.onClose?.((reason) => {
    if (lost) return;
    lost = reason;
    const ended = [...running.values()];
    running.clear();
    for (const target of ended) target.onExit?.({ code: null, signal: HOST_CONNECTION_LOST });
    const stopped = [...watching.values()];
    watching.clear();
    for (const target of stopped) target.onEnd?.(reason);
  });
  const home = await ask(wire, { op: "home" }, z.string());
  const shell = await ask(wire, { op: "shell" }, z.string());
  const helper = await ask(wire, { op: "helper" }, z.string().nullable());
  const ripgrep = await ask(wire, { op: "ripgrep" }, z.string().nullable());
  const stat =
    (op: "stat" | "lstat") =>
    async (path: string): Promise<HostStat> =>
      ask(wire, { op, path }, statSchema);
  const readFile = async (path: string): Promise<Uint8Array<ArrayBuffer>> =>
    fromBase64(await ask(wire, { op: "readFile", path }, z.string()));

  let listening = false;
  const route = (event: HostEvent): void => {
    if (event.event === "changed") {
      watching.get(event.watchId)?.onChange(event.name);
      return;
    }
    if (event.event === "watchEnded") {
      const target = watching.get(event.watchId);
      watching.delete(event.watchId);
      target?.onEnd?.(new Error(event.message));
      return;
    }
    const target = running.get(event.processId);
    if (!target) return;
    if (event.event === "data") target.onData?.(fromBase64(event.base64));
    else if (event.event === "stderr") target.onStderr?.(fromBase64(event.base64));
    else {
      running.delete(event.processId);
      target.onExit?.({ code: event.code, signal: event.signal });
    }
  };

  /** Starts hearing what the host says on its own, once; a link that cannot carry events refuses. */
  const listen = (what: string): void => {
    if (!wire.onEvent) throw new Error(`this link cannot carry ${what}`);
    if (listening) return;
    wire.onEvent(route);
    listening = true;
  };

  // NOTE: A call about a process or watch that has already ended fails; that is not news to the caller.
  const tell = (call: HostCall): Promise<void> =>
    ask(wire, call, z.null()).then(
      () => undefined,
      () => undefined,
    );

  const watch = async (path: string, options: HostWatchOptions): Promise<HostWatch> => {
    listen("a watch");
    const watchId = crypto.randomUUID();
    watching.set(watchId, options);
    try {
      await ask(wire, { op: "watch", watchId, path }, z.null());
    } catch (error) {
      watching.delete(watchId);
      throw error;
    }
    return {
      close: () => {
        watching.delete(watchId);
        return tell({ op: "unwatch", watchId });
      },
    };
  };

  const spawn = async (options: HostSpawnOptions): Promise<HostProcess> => {
    listen("a running process");
    const processId = crypto.randomUUID();
    running.set(processId, options);
    const env = options.env
      ? Object.fromEntries(Object.entries(options.env).map(([key, value]) => [key, value ?? null]))
      : undefined;
    let started: { pid: number | null };
    try {
      started = await ask(
        wire,
        {
          op: "spawn",
          processId,
          command: options.command,
          args: [...options.args],
          ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
          ...(env === undefined ? {} : { env }),
          ...(options.pty === undefined ? {} : { pty: { ...options.pty } }),
        },
        spawnResultSchema,
      );
    } catch (error) {
      running.delete(processId);
      throw error;
    }
    return {
      pid: started.pid,
      write: (data) =>
        void tell({
          op: "write",
          processId,
          base64: toBase64(typeof data === "string" ? new TextEncoder().encode(data) : data),
        }),
      resize: (cols, rows) => void tell({ op: "resize", processId, cols, rows }),
      kill: () => tell({ op: "kill", processId }),
      close: () => tell({ op: "close", processId }),
    };
  };

  return {
    id,
    home,
    shell,
    helper,
    ripgrep,
    fs: {
      readdir: (path): Promise<readonly HostDirEntry[]> =>
        ask(wire, { op: "readdir", path }, z.array(dirEntrySchema)),
      stat: stat("stat"),
      lstat: stat("lstat"),
      realpath: (path) => ask(wire, { op: "realpath", path }, z.string()),
      readFile,
      blob: async (path) => new Blob([await readFile(path)]),
      writeFile: async (path, data) => {
        const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
        await ask(wire, { op: "writeFile", path, base64: toBase64(bytes) }, z.null());
      },
      rename: async (from, to) => {
        await ask(wire, { op: "rename", from, to }, z.null());
      },
      mkdir: async (path, options) => {
        await ask(
          wire,
          {
            op: "mkdir",
            path,
            ...(options?.recursive === undefined ? {} : { recursive: options.recursive }),
          },
          z.null(),
        );
      },
      watch,
    },
    exec: {
      run: (command, args, options = {}): Promise<HostCommandResult> => {
        const env = options.env
          ? Object.fromEntries(
              Object.entries(options.env).map(([key, value]) => [key, value ?? null]),
            )
          : undefined;
        return ask(
          wire,
          {
            op: "run",
            command,
            args: [...args],
            ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
            ...(env === undefined ? {} : { env }),
            ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
            ...(options.maxOutputBytes === undefined
              ? {}
              : { maxOutputBytes: options.maxOutputBytes }),
          },
          commandResultSchema,
        );
      },
      spawn,
    },
  };
}
