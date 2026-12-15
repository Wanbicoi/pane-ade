#!/usr/bin/env bun
// @unit smoke.server Boot a real server and drive its child-process panes over HTTP and WebSocket
// Starts the server on a free port with a throwaway database and config
// (overriding any PANE_ADE_DB or PANE_ADE_PORT in the environment), then checks the
// snapshot push, a terminal's input and output, an OSC report reaching the agents
// process, search, the explorer, git and the exit push. It needs no browser; it
// does not replace a human opening the panes once.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "@pane-ade/core/errors";
import { paneSchema, workspaceSchema } from "@pane-ade/core/schema";
import { z } from "zod";
import { stateSnapshot } from "../../packages/kernel/protocol/src/push.ts";
import { searchFilesResponseSchema } from "../../packages/kernel/search/src/shared/rest.ts";
import { agentsChanged } from "../../packages/panes/agents/src/shared/contract/record.ts";
import {
  parseExplorerGitChanges,
  parseExplorerListing,
} from "../../packages/panes/explorer/src/shared/listing.ts";
import {
  terminalExitPush,
  terminalOutputPush,
} from "../../packages/panes/terminal/src/shared/messages.ts";
import { startPiped } from "../lib/process.ts";

// NOTE: Third-party clients are installed under the apps, not the repo root, so they are
// loaded by path and typed by the little this script uses of them.
interface TrpcClient {
  query(path: string, input?: unknown): Promise<unknown>;
  mutation(path: string, input?: unknown): Promise<unknown>;
}
type TrpcModule = Record<string, unknown> & {
  createTRPCUntypedClient(options: unknown): TrpcClient;
  httpBatchLink(options: unknown): unknown;
};

function isTrpcModule(module: Record<string, unknown>): module is TrpcModule {
  return (
    typeof module.createTRPCUntypedClient === "function" &&
    typeof module.httpBatchLink === "function"
  );
}

const fromServer = join(import.meta.dir, "../../packages/apps/server");
const loadFromServer = (name: string): Promise<Record<string, unknown>> =>
  import(Bun.resolveSync(name, fromServer));
const trpc = await loadFromServer("@trpc/client");
if (!isTrpcModule(trpc)) throw new Error("@trpc/client is missing the expected exports");
const { createTRPCUntypedClient, httpBatchLink } = trpc;
const superjson = (await loadFromServer("superjson")).default;

interface Parseable<T> {
  safeParse(raw: unknown): { success: true; data: T } | { success: false };
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = probe.port ?? 0;
  await probe.stop(true);
  return port;
}

const PORT = await freePort();
const dir = mkdtempSync(join(tmpdir(), "pane-ade-smoke-"));
const project = join(dir, "project");
mkdirSync(project);
writeFileSync(join(project, "hello.txt"), "hello\n");
writeFileSync(join(project, "Makefile"), "smoke-task:\n\techo ok\n");
writeFileSync(
  join(dir, "config.json"),
  JSON.stringify({ port: PORT, host: "127.0.0.1", database: join(dir, "pane-ade.db") }),
);

const server = startPiped(["bun", join(import.meta.dir, "../../packages/apps/server/src/dev.ts")], {
  cwd: project,
  env: {
    ...process.env,
    PANE_ADE_CONFIG: join(dir, "config.json"),
    PANE_ADE_DB: join(dir, "pane-ade.db"),
    PANE_ADE_PORT: String(PORT),
  },
});
const logs: string[] = [];
async function collect(stream: ReadableStream<Uint8Array> | number): Promise<void> {
  if (typeof stream === "number") return;
  for await (const chunk of stream) logs.push(new TextDecoder().decode(chunk));
}
void collect(server.stderr);
void collect(server.stdout);

const log = (m: string) => console.log(m);
async function until(check: () => boolean | Promise<boolean>, what: string, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await Bun.sleep(100);
  }
  throw new Error(`timed out: ${what}`);
}

const frameSchema = z.object({ method: z.string(), params: z.unknown().optional() });
type Frame = z.infer<typeof frameSchema>;

let failed = false;
try {
  const t0 = performance.now();
  await until(async () => {
    try {
      return (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok;
    } catch {
      return false;
    }
  }, "server health");
  log(`server up in ${Math.round(performance.now() - t0)} ms`);

  const frames: Frame[] = [];
  const pushed = <T>(method: string, schema: Parseable<T>): T[] => {
    const matching: T[] = [];
    for (const frame of frames) {
      if (frame.method !== method) continue;
      const result = schema.safeParse(frame.params);
      if (result.success) matching.push(result.data);
    }
    return matching;
  };

  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  ws.onmessage = (event) => {
    try {
      const frame = frameSchema.safeParse(JSON.parse(String(event.data)));
      if (frame.success) frames.push(frame.data);
    } catch {}
  };
  await until(() => pushed("state.snapshot", stateSnapshot).length > 0, "state.snapshot over WS");
  log("ws: state.snapshot received");

  const trpc = createTRPCUntypedClient({
    links: [httpBatchLink({ url: `http://127.0.0.1:${PORT}/trpc`, transformer: superjson })],
  });
  const query = async <T>(path: string, schema: Parseable<T>, input?: unknown): Promise<T> => {
    const result = schema.safeParse(await trpc.query(path, input));
    if (!result.success) throw new Error(`${path} response did not match its schema`);
    return result.data;
  };
  const mutate = async <T>(path: string, schema: Parseable<T>, input?: unknown): Promise<T> => {
    const result = schema.safeParse(await trpc.mutation(path, input));
    if (!result.success) throw new Error(`${path} response did not match its schema`);
    return result.data;
  };
  const workspaces = await query("workspace.list", z.array(workspaceSchema));
  const ws0 = workspaces[0];
  if (!ws0) throw new Error("no workspace in the snapshot");
  log(`workspace: ${ws0.path}`);
  // The control plane describes itself: ctl is only a caller of these two.
  const catalog = await query(
    "catalog.get",
    z.object({
      panes: z.array(z.object({ type: z.string() })),
      panePackages: z.array(z.unknown()),
    }),
  );
  if (!catalog.panes.some((pane) => pane.type === "terminal"))
    throw new Error("catalog lacks terminal");
  const procedures = await query(
    "catalog.procedures",
    z.array(z.object({ path: z.string(), type: z.string() })),
  );
  if (!procedures.some((entry) => entry.path === "pane.create" && entry.type === "mutation")) {
    throw new Error("catalog.procedures lacks pane.create");
  }
  log(`catalog: ${catalog.panes.length} pane type(s), ${procedures.length} procedure(s)`);
  // A new workspace starts empty, so the smoke makes the terminal it drives.
  const term = await mutate("pane.create", paneSchema, { surfaceId: ws0.id, type: "terminal" });

  const started = await mutate("terminal.start", z.object({ started: z.boolean() }), {
    paneId: term.id,
    cols: 80,
    rows: 24,
  });
  log(`terminal.start -> started=${started.started}`);
  await trpc.mutation("terminal.input", { paneId: term.id, data: "echo smoke-$((6*7))\n" });
  await until(
    () =>
      pushed("terminal.output", terminalOutputPush).some((output) =>
        output.data.includes("smoke-42"),
      ),
    "terminal output over WS",
  );
  log("terminal: output frame with smoke-42 pushed over WS");

  await trpc.mutation("terminal.input", {
    paneId: term.id,
    data: "printf '\\033]7501;state=working:id=job:title=c21va2U=\\007'\n",
  });
  await until(
    () =>
      pushed("agents.changed", agentsChanged).some((change) =>
        change.agents.some((agent) => agent.paneId === term.id),
      ),
    "agents.changed push",
  );
  log("agents: agents.changed pushed with the terminal's record");
  const agents = await query("agents.list", z.array(agentsChanged.shape.agents.element));
  log(`agents.list -> ${agents.length} record(s)`);

  const files = await query("search.files", searchFilesResponseSchema, {
    workspaceId: ws0.id,
    q: "hello",
  });
  log(`search.files -> ${JSON.stringify(files.files.map((f) => f.relative))}`);
  if (!files.files.some((f) => f.relative === "hello.txt"))
    throw new Error("search did not find hello.txt");

  const listing = parseExplorerListing(
    await trpc.query("explorer.list", {
      workspaceId: ws0.id,
      root: ws0.path,
      dir: ws0.path,
      relative: "",
    }),
  );
  if (!listing) throw new Error("explorer.list response did not match its schema");
  log(`explorer.list -> ${listing.entries.map((e) => e.name).join(",")}`);

  const changes = parseExplorerGitChanges(
    await trpc.query("explorer.gitChanges", { workspaceId: ws0.id, root: ws0.path }),
  );
  if (!changes) throw new Error("explorer.gitChanges response did not match its schema");
  log(`explorer.gitChanges -> repo=${changes.repo}`);

  await trpc.mutation("terminal.kill", { paneId: term.id });
  await until(
    () => pushed("terminal.exit", terminalExitPush).some((exit) => exit.paneId === term.id),
    "terminal.exit over WS",
  );
  log("terminal: exit frame pushed after kill");
  ws.close();
} catch (error) {
  failed = true;
  console.error(`SMOKE FAILED: ${errorMessage(error)}`);
  console.error(logs.join("").slice(-2000));
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
