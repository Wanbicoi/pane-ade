import { PaneAdeError } from "@pane-ade/core";
import { createTRPCUntypedClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import superjson from "superjson";
import { z } from "zod";

const DEFAULT_PORT = 4780;
const DEFAULT_HOST = "127.0.0.1";

/** What `pane-ade ctl --help` adds after the generated usage: where to start, and the target. */
export const CTL_GUIDE = `
Start with \`pane-ade ctl call catalog.get\`: pane types with their config schema, commands, pane packages.
Then \`pane-ade ctl procedures pane\` for what a namespace accepts, and \`pane-ade ctl call pane.list\`.
The procedures are the ones the browser uses, so anything the UI can do to the server, ctl can.

Example: pane-ade ctl call pane.create '{"type":"terminal","title":"build"}'
Print one value with --field: pane-ade ctl call --field id pane.create '{"type":"terminal"}' prints the new pane's id.

Target: --url <http://host:port>, or --host/--port, or PANE_ADE_URL, or PANE_ADE_HOST/PANE_ADE_PORT (default ${DEFAULT_HOST}:${DEFAULT_PORT}). PANE_ADE_URL is the address this shell can reach; PANE_ADE_HOST is the address the server binds.`;

export interface CtlOptions {
  url?: string;
  host?: string;
  port?: string;
  /** A dot path into the result (`result.0.id`); only that value is printed. */
  field?: string;
}

interface Procedures {
  query(path: string, input?: unknown): Promise<unknown>;
  mutate(path: string, input?: unknown): Promise<unknown>;
}

const procedureListSchema = z.array(
  z.object({ path: z.string(), type: z.enum(["query", "mutation", "subscription"]) }).loose(),
);

/** @public The URL `ctl` targets. An explicit --url/--host/--port wins over the env; PANE_ADE_URL wins over the bind host and port. Tested directly; `connect` is the caller. */
export function ctlBaseUrl(options: CtlOptions, env: NodeJS.ProcessEnv): string {
  if (options.url !== undefined) return options.url;
  const explicit = options.host !== undefined || options.port !== undefined;
  if (!explicit && env.PANE_ADE_URL) return env.PANE_ADE_URL;
  const port = options.port ?? env.PANE_ADE_PORT ?? String(DEFAULT_PORT);
  return `http://${options.host ?? env.PANE_ADE_HOST ?? DEFAULT_HOST}:${port}`;
}

// @unit cli.ctl-connect Find the running server and open a control-plane client
// The server trusts loopback callers, so no credential is sent.
function connect(options: CtlOptions): Procedures {
  const base = ctlBaseUrl(options, process.env);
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

/** The value at a dot path: object keys, and array positions as numbers. */
export function selectField(value: unknown, path: string): unknown {
  let current = value;
  for (const key of path.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(key) && Number(key) < current.length) {
      current = current[Number(key)];
    } else if (typeof current === "object" && current !== null && Object.hasOwn(current, key)) {
      current = Reflect.get(current, key);
    } else {
      throw new PaneAdeError(`--field ${path}: the result has no "${key}"`);
    }
  }
  return current;
}

/** A string prints bare, so `--field id` feeds a shell variable; anything else prints as JSON. */
function printField(value: unknown, path: string): void {
  const picked = selectField(value, path);
  if (typeof picked === "string") console.log(picked);
  else print(picked);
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

// @unit cli.ctl-procedures List procedures with their input schemas
export async function ctlProcedures(
  prefix: string | undefined,
  options: CtlOptions,
): Promise<void> {
  // @call cli.ctl-connect Find the running server and open a control-plane client
  const listed = await listProcedures(connect(options));
  print(prefix === undefined ? listed : listed.filter((entry) => entry.path.startsWith(prefix)));
}

// @unit cli.ctl-call Call one procedure
// A query or a mutation is chosen from the server's own list, so the agent
// never says which, and a mistyped path gets the nearest real ones back.
export async function ctlCall(
  path: string,
  input: string | undefined,
  options: CtlOptions,
): Promise<void> {
  const json = parseInput(input);
  // @call cli.ctl-connect Find the running server and open a control-plane client
  const server = connect(options);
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
  const result =
    known.type === "query" ? await server.query(path, json) : await server.mutate(path, json);
  if (options.field === undefined) print(result);
  else printField(result, options.field);
}
