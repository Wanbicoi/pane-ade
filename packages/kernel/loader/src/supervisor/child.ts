import { errorMessage } from "@pane-ade/core";
import type { CommandRunner, CommandSpawnOptions } from "@pane-ade/sdk/server";
import { paneLog } from "../pane-log.ts";
import { createRpcPeer, pumpLines, type RpcPeer } from "../rpc.ts";
import { selfCommand } from "../self-command.ts";

export interface SpawnedChild {
  proc: Bun.Subprocess;
  peer: RpcPeer;
}

interface SpawnChildOptions {
  id: string;
  /** Starts the program instead of `selfCommand()`; a test names a stand-in. */
  self?: readonly string[];
  serverEntry: string;
  dataDir: string;
  cwd: string;
  /** The pane's own folder, from the loader; absent for a built-in child. */
  paneDir?: string;
  env: Readonly<Record<string, string | undefined>>;
  config: { section: unknown } | null;
  runner: CommandRunner;
  onRequest(method: string, params: unknown, signal: AbortSignal): unknown | Promise<unknown>;
  onPush(method: string, params: unknown): void;
  onExit(child: SpawnedChild, code: number): void;
}

// @unit loader.spawn-pane-child Spawn a pane's child process and wire its JSON-RPC peer
// The config section is sent before the child finishes importing; the
// pipe buffers it until the child reads. The command and the environment are
// explicit, so a test can assert them without starting a process.
export function spawnChild(options: SpawnChildOptions): SpawnedChild {
  const [program = process.execPath, ...programArgs] = options.self ?? selfCommand();
  const command: CommandSpawnOptions = {
    command: program,
    args: [...programArgs, "child", options.serverEntry, options.id, options.dataDir],
    cwd: options.cwd,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...options.env,
      PANE_ADE_PANE_PACKAGE_ID: options.id,
      PANE_ADE_PANE_DIR: options.paneDir,
    },
  };
  const child = options.runner.spawn(command);
  const stdin = child.stdin;
  if (!stdin || typeof stdin === "number") {
    throw new Error(`${options.id}: child stdin is not a pipe`);
  }
  const stdout = child.stdout;
  const stderr = child.stderr;
  if (!stdout || typeof stdout === "number" || !stderr || typeof stderr === "number") {
    throw new Error(`${options.id}: child output is not a pipe`);
  }

  const peer = createRpcPeer({
    write: (line) => {
      // Windows reports a write to a child that has just exited (EPIPE) as an error, not silently.
      const gone = (error: unknown) =>
        peer.close(new Error(`${options.id} is gone: ${errorMessage(error)}`));
      try {
        Promise.resolve(stdin.write(`${line}\n`)).catch(gone);
        Promise.resolve(stdin.flush?.()).catch(gone);
      } catch (error) {
        gone(error);
      }
    },
    onRequest: options.onRequest,
    onPush: options.onPush,
    onPushError: (method, error) =>
      paneLog(options.id).error(`push ${method} failed: ${errorMessage(error)}`),
    onOtherLine: (line) => paneLog(options.id).info(`stdout: ${line}`),
  });
  if (options.config) peer.notify("pane.config", options.config);

  void pumpLines(stdout, (line) => peer.receive(line), {
    onOversize: (bytes) =>
      paneLog(options.id).error(`stdout line of ${bytes} bytes dropped: over the protocol cap`),
  }).catch((error: unknown) =>
    paneLog(options.id).error(`stdout pump failed: ${errorMessage(error)}`),
  );
  void pumpLines(
    stderr,
    (line) => {
      if (line.trim().length > 0) paneLog(options.id).warn(`stderr: ${line}`);
    },
    {
      onOversize: (bytes) =>
        paneLog(options.id).warn(`stderr line of ${bytes} bytes dropped: over the protocol cap`),
    },
  ).catch((error: unknown) =>
    paneLog(options.id).error(`stderr pump failed: ${errorMessage(error)}`),
  );

  const spawned: SpawnedChild = { proc: child, peer };
  void child.exited.then((code) => {
    peer.close(new Error(`${options.id} exited with code ${code}`));
    options.onExit(spawned, code);
  });
  return spawned;
}

export async function killChild(proc: Bun.Subprocess | null): Promise<void> {
  if (!proc) return;
  proc.kill();
  await proc.exited.catch(() => {});
}
