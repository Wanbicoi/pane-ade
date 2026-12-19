/*
 * What the smoke runs share: starting the server, driving a terminal through `ctl`, reading its
 * output from the websocket, and a ripgrep search. The server is `bun pane-ade.ts` from source, or
 * the program `PANE_ADE_BIN` names (a compiled binary), so a source run and a binary run are
 * checked by the same code.
 */
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { treeKillCommand } from "@pane-ade/core/local-host";
import { z } from "zod";
import { removeScratch } from "../../packages/apps/server/src/test-dir.ts";

export const PORT = Number(process.env.SMOKE_PORT ?? "4791");
/** What starts pane-ade: the compiled binary `PANE_ADE_BIN` names, else the source. */
export const PROGRAM: readonly string[] = process.env.PANE_ADE_BIN
  ? [process.env.PANE_ADE_BIN]
  : [process.execPath, join(import.meta.dir, "../../packages/apps/cli/bin/pane-ade.ts")];
const WAIT_MS = 20_000;
const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";

/** What a shell runs to show its size, and the line that says 100 columns by 30 rows. */
interface Shell {
  readonly name: string;
  /** `SHELL` for the server; undefined leaves it unset, which is how Windows starts. */
  readonly shell: string | undefined;
  readonly size: string;
  readonly sized: RegExp;
}

const POSIX = { size: "stty size", sized: /^30 100\s*$/m } as const;
export const shells: Shell[] = [{ name: "default shell", shell: undefined, ...POSIX }];
if (process.platform === "win32") {
  shells[0] = {
    name: "default shell (PowerShell, else cmd.exe)",
    shell: undefined,
    size: "[Console]::WindowWidth",
    sized: /^100\s*$/m,
  };
  shells.push({
    name: "cmd.exe",
    shell: process.env.ComSpec ?? "cmd.exe",
    size: "mode con",
    sized: /Columns:\s+100/,
  });
  if (existsSync(GIT_BASH)) shells.push({ name: "Git Bash", shell: GIT_BASH, ...POSIX });
}

export const baseEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && key !== "SHELL") baseEnv[key] = value;
}

export async function ctl(
  env: Record<string, string>,
  path: string,
  input: unknown,
): Promise<unknown> {
  const run = Bun.spawn({
    cmd: [...PROGRAM, "ctl", "call", path, JSON.stringify(input), "--port", String(PORT)],
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
  ]);
  if ((await run.exited) !== 0) throw new Error(`ctl ${path} failed: ${err.trim() || out.trim()}`);
  return out.trim() === "" ? null : JSON.parse(out);
}

/** Resolves when the server prints its `open` line, which it does once it listens. */
async function waitForServer(stdout: ReadableStream<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder();
  let seen = "";
  for await (const chunk of stdout) {
    const text = decoder.decode(chunk, { stream: true });
    process.stdout.write(text);
    seen += text;
    if (seen.includes("open  ")) return;
  }
  throw new Error(`the server ended before it listened:\n${seen}`);
}

/** Ends the server and its child processes, which would otherwise keep its files open on Windows. */
async function stopServer(server: Bun.Subprocess): Promise<void> {
  const tree = treeKillCommand(server.pid, process.platform);
  if (tree !== undefined) await Bun.spawn({ cmd: tree, stdout: "ignore", stderr: "ignore" }).exited;
  server.kill();
  await server.exited;
}

export function field(value: unknown, name: string): string {
  const found = z.record(z.string(), z.unknown()).parse(value)[name];
  if (typeof found !== "string") throw new Error(`no ${name} in ${JSON.stringify(value)}`);
  return found;
}

const outputFrame = z.object({
  method: z.literal("terminal.output"),
  params: z.object({ paneId: z.string(), data: z.string() }),
});

// `plain` removes escape sequences, so a pattern sees the lines a person reads. ConPTY moves the
// cursor to a row where a Unix terminal prints a newline, so a move counts as one.
// biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are what this removes
const OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are what this removes
const MOVE = /\x1b\[[0-9;]*[Hfd]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are what this removes
const CSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

function plain(text: string): string {
  return text.replace(OSC, "").replace(MOVE, "\n").replace(CSI, "");
}

/** The terminal output the browser would receive from the websocket. */
export function listen(): {
  opened: Promise<void>;
  waitFor(paneId: string, line: RegExp, label: string): Promise<void>;
  close(): void;
} {
  const printed = new Map<string, string>();
  const checks = new Set<() => void>();
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  socket.onmessage = (event) => {
    const frame = outputFrame.safeParse(JSON.parse(String(event.data)));
    if (!frame.success) return;
    const { paneId, data } = frame.data.params;
    printed.set(paneId, `${printed.get(paneId) ?? ""}${data}`);
    for (const check of checks) check();
  };
  return {
    opened: new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("the websocket did not open"));
    }),
    waitFor: (paneId, line, label) =>
      new Promise<void>((resolve, reject) => {
        const seen = () => plain(printed.get(paneId) ?? "");
        const check = () => {
          if (!line.test(seen())) return;
          clearTimeout(timer);
          checks.delete(check);
          resolve();
        };
        const timer = setTimeout(() => {
          checks.delete(check);
          reject(new Error(`${label}: no ${line} in ${JSON.stringify(seen())}`));
        }, WAIT_MS);
        checks.add(check);
        check();
      }),
    close: () => socket.close(),
  };
}

/** Runs `task` against a server started on a fresh database, and stops it and its children after. */
export async function withServer(
  env: Record<string, string>,
  task: (dataDir: string) => Promise<void>,
  args: (dataDir: string) => string[] = () => ["--safe"],
): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), "pane-ade-smoke-"));
  let server: Bun.Subprocess<"ignore", "pipe", "inherit"> | undefined;
  try {
    server = Bun.spawn({
      cmd: [
        ...PROGRAM,
        ...args(dataDir),
        "--port",
        String(PORT),
        "--db",
        join(dataDir, "pane-ade.db"),
      ],
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    });
    await waitForServer(server.stdout);
    await task(dataDir);
  } finally {
    if (server !== undefined) await stopServer(server);
    await removeScratch(dataDir);
  }
}

/** A terminal in the shell prints a command's output, takes a resize and returns non-ASCII text. */
export async function checkShell(shell: Shell): Promise<void> {
  const env = shell.shell === undefined ? baseEnv : { ...baseEnv, SHELL: shell.shell };
  await withServer(env, async () => {
    const live = listen();
    try {
      await live.opened;
      const pane = await ctl(env, "pane.create", { type: "terminal" });
      const paneId = field(pane, "id");
      await ctl(env, "terminal.start", {
        paneId,
        cols: 80,
        rows: 24,
        workspaceId: field(pane, "surfaceId"),
      });
      const listed = JSON.stringify(await ctl(env, "terminal.list", {}));
      if (!listed.includes(paneId) || !listed.includes('"running":true')) {
        throw new Error(`${shell.name}: the terminal is not running: ${listed}`);
      }
      const expectLine = (label: string, line: RegExp) =>
        live.waitFor(paneId, line, `${shell.name}, ${label}`);
      const type = (command: string) =>
        ctl(env, "terminal.input", { paneId, data: `${command}\r` });

      await type("echo smoke-output");
      await expectLine("output", /^smoke-output\s*$/m);
      await type("echo héllo 日本");
      await expectLine("non-ASCII", /^héllo\s+日本\s*$/m);
      await ctl(env, "terminal.resize", { paneId, cols: 100, rows: 30 });
      // The resize reaches the shell a moment after the call returns, and input typed in that moment can
      // lose its first characters ("tty size" for "stty size"): the command is typed again until it runs.
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        await type(shell.size);
        try {
          await expectLine("resize", shell.sized);
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (lastError !== undefined) throw lastError;
      await ctl(env, "terminal.kill", { paneId });
      console.log(`smoke ok: ${shell.name}`);
    } finally {
      live.close();
    }
  });
}

/** A real ripgrep search of a folder answers with wire paths: forward slashes, the drive kept. */
export async function checkSearch(): Promise<void> {
  await withServer(baseEnv, async (dataDir) => {
    const folder = join(dataDir, "folder");
    mkdirSync(join(folder, "sub"), { recursive: true });
    writeFileSync(join(folder, "sub", "a.txt"), "needle-token here\n");
    const workspace = await ctl(baseEnv, "workspace.create", { path: folder });
    const found = z
      .object({ matches: z.array(z.object({ path: z.string(), relative: z.string() })) })
      .parse(
        await ctl(baseEnv, "search.text", {
          workspaceId: field(workspace, "id"),
          q: "needle-token",
        }),
      );
    const root = field(workspace, "path");
    const [match] = found.matches;
    if (match?.relative !== "sub/a.txt" || match.path !== `${root}/sub/a.txt`) {
      throw new Error(
        `search.text did not answer with a wire path under ${root}: ${JSON.stringify(found)}`,
      );
    }
    console.log(`smoke ok: search ${match.path}`);
  });
}
