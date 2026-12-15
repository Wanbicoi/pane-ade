import { PaneAdeError } from "@pane-ade/core";
import { createTRPCUntypedClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import superjson from "superjson";
import { z } from "zod";

const DEFAULT_PORT = 4780;
const DEFAULT_HOST = "127.0.0.1";

export const CTL_HELP = `pane-ade ctl — call any procedure of a running pane-ade server (prints JSON)

  pane-ade ctl procedures [prefix]        list procedures: path, query or mutation, input JSON Schema
  pane-ade ctl call <path> [json]         call one procedure with a JSON input
  pane-ade ctl help                       this text

Start with \`pane-ade ctl call catalog.get\`: pane types with their config schema, commands, pane packages.
Then \`pane-ade ctl procedures pane\` for what a namespace accepts, and \`pane-ade ctl call pane.list\`.
The procedures are the ones the browser uses, so anything the UI can do to the server, ctl can.

Example: pane-ade ctl call pane.create '{"type":"terminal","title":"build"}'

Target: --url <http://host:port>, or --host/--port, or PANE_ADE_HOST/PANE_ADE_PORT (default ${DEFAULT_HOST}:${DEFAULT_PORT}).`;

interface CtlOptions {
  url?: string;
  host?: string;
  port?: string;
}

interface Procedures {
  query(path: string, input?: unknown): Promise<unknown>;
  mutate(path: string, input?: unknown): Promise<unknown>;
}

const procedureListSchema = z.array(
  z.object({ path: z.string(), type: z.enum(["query", "mutation", "subscription"]) }).loose(),
);

// @unit cli.ctl-connect Find the running server and open a control-plane client
// The server trusts loopback callers, so no credential is sent.
function connect(options: CtlOptions): Procedures {
  const port = options.port ?? process.env.PANE_ADE_PORT ?? String(DEFAULT_PORT);
  const base =
    options.url ?? `http://${options.host ?? process.env.PANE_ADE_HOST ?? DEFAULT_HOST}:${port}`;
  const client = createTRPCUntypedClient({
    links: [
      httpBatchLink({
        url: `${base.replace(/\/$/, "")}/trpc`,
        transformer: superjson,
      }),
    ],
  });
  // NOTE: A dead port must fail, not hang the agent.
  const timeout = () => AbortSignal.timeout(10_000);
  // NOTE: A failed call is one line for the agent, not a stack trace.
  async function call(run: () => Promise<unknown>): Promise<unknown> {
    try {
      return await run();
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      // NOTE: A reply from the server carries `data`; anything else never reached one.
      const reached = error instanceof TRPCClientError && error.data !== undefined;
      throw new PaneAdeError(
        reached ? cause : `${cause}: no pane-ade server at ${base}; check it is running and --port`,
      );
    }
  }
  return {
    query: (path, input) => call(() => client.query(path, input, { signal: timeout() })),
    mutate: (path, input) => call(() => client.mutation(path, input, { signal: timeout() })),
  };
}

function print(value: unknown): void {
  console.log(JSON.stringify(value === undefined ? null : value, null, 2));
}

async function listProcedures(server: Procedures) {
  return procedureListSchema.parse(await server.query("catalog.procedures"));
}

function parseInput(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new PaneAdeError(
      `the input is not valid JSON (${cause}); quote it as one shell argument`,
    );
  }
}

// @unit cli.ctl Run a control subcommand against the running server
// There are no per-pane verbs: every capability is a procedure on the
// server, so ctl can drive anything the server grows without being edited.
export async function runCtl(args: readonly string[], options: CtlOptions): Promise<void> {
  const [verb, first, second] = args;
  if (verb === undefined || verb === "help") {
    // @call cli.ctl-help Print the usage
    printHelp();
    return;
  }
  // @call cli.ctl-connect Find the running server and open a control-plane client
  const server = connect(options);
  switch (verb) {
    case "procedures":
      // @call cli.ctl-procedures List procedures with their input schemas
      await runProcedures(server, first);
      return;
    case "call":
      // @call cli.ctl-call Call one procedure
      await runCall(server, first, second);
      return;
    default:
      throw new PaneAdeError(`unknown ctl verb "${verb}"\n\n${CTL_HELP}`);
  }
}

// @unit cli.ctl-help Print the usage
function printHelp(): void {
  console.log(CTL_HELP);
}

// @unit cli.ctl-procedures List procedures with their input schemas
async function runProcedures(server: Procedures, prefix: string | undefined): Promise<void> {
  const listed = await listProcedures(server);
  print(prefix === undefined ? listed : listed.filter((entry) => entry.path.startsWith(prefix)));
}

// @unit cli.ctl-call Call one procedure
// A query or a mutation is chosen from the server's own list, so the agent
// never says which, and a mistyped path gets the nearest real ones back.
async function runCall(
  server: Procedures,
  path: string | undefined,
  input: string | undefined,
): Promise<void> {
  if (path === undefined) throw new PaneAdeError("usage: pane-ade ctl call <path> [json]");
  const json = parseInput(input);
  const listed = await listProcedures(server);
  const known = listed.find((entry) => entry.path === path);
  if (!known) {
    const namespace = path.split(".")[0] ?? path;
    const near = listed
      .filter((entry) => entry.path.startsWith(namespace))
      .map((entry) => entry.path);
    const hint = near.length > 0 ? `; ${namespace}.* has: ${near.join(", ")}` : "";
    throw new PaneAdeError(`no procedure "${path}"${hint}. See: pane-ade ctl procedures`);
  }
  if (known.type === "subscription") {
    throw new PaneAdeError(`"${path}" is a subscription, which ctl cannot stream`);
  }
  print(known.type === "query" ? await server.query(path, json) : await server.mutate(path, json));
}
