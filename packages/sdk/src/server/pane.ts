import { PaneAdeError, type WorkspaceLookup } from "@pane-ade/core";
import type { Kysely } from "kysely";
import type { z } from "zod";
import type { ServiceKey } from "../shared/service-key.ts";
import type { ServerMigration } from "./manifest.ts";

/*
 * NOTE: The server contract for panes that run in their own process: the ones a
 * user writes or ejects into the config folder. Built-in panes keep the
 * richer in-process `ServerManifest`; this contract is the small, serializable
 * subset that survives a process boundary, so everything here is plain data.
 */

/**
 * The flat ids and states a log line carries. Strings past 200 characters are refused, as is
 * anything nested: a line is searched by its fields, never read for a body.
 * @public Contract for user panes.
 */
export type PaneLogFields = Record<string, string | number | boolean | null | undefined>;

/** @public Contract for user panes. */
export interface PaneHostContext {
  readonly id: string;
  readonly dataDir: string;
  /**
   * Open this pane's own SQLite database (`<dataDir>/pane.db`) and run `migrations`
   * on it. Keys name the steps and run in key order, so number them (`0001_notes`);
   * each runs once, and a step added later runs on the next start. `Schema` is the
   * pane's table types, which never include the system's.
   */
  openDatabase<Schema>(
    migrations: Readonly<Record<string, ServerMigration>>,
  ): Promise<Kysely<Schema>>;
  /**
   * Open the system database (workspaces, panes, layout) for reading. Every write is
   * refused. The tables are the kernel's, so `Schema` types only the ones the pane reads.
   */
  openSystemDatabase<Schema>(): Promise<Kysely<Schema>>;
  /**
   * Read the workspaces and resolve a path to a canonical absolute one: a
   * relative path starts at the workspace root, and any other path is allowed.
   */
  readonly workspaces: Pick<WorkspaceLookup, "list" | "resolve">;
  publish(method: string, params: unknown): void;
  /**
   * Write a line to the diagnostics log under this pane's id. `fields` are flat ids and states
   * (never message bodies) that make the line searchable. A `debug` line is a trace kept in
   * the file only; give it a short dotted name such as `area.what-happened`.
   */
  log(level: "debug" | "info" | "warn" | "error", message: string, fields?: PaneLogFields): void;
  onPaneClose(handler: (paneId: string) => void | Promise<void>): void;
  /**
   * NOTE: Services this pane declared in `requires`. Calls go through
   * the kernel, so they are async and fail fast with a typed error while the
   * provider is down. A service this pane did not declare is refused.
   */
  readonly services: {
    get<T>(key: ServiceKey<T>): T;
  };
  /** Runs when a service this pane uses was lost and came back, or fell behind. */
  onServiceResync(handler: (serviceId: string) => void): void;
  /**
   * This pane's own config section, as the kernel last validated it, or
   * `undefined` before the first one arrives. Other panes' sections are
   * never sent.
   */
  config<T = unknown>(): T | undefined;
  onConfig(handler: (config: unknown) => void): void;
}

/** @public Contract for user panes. */
export interface ServiceProvision {
  readonly key: ServiceKey<unknown>;
  readonly implementation: object;
}

// @unit sdk.provide-service Bind an implementation to a service key
// Keeps the implementation checked against the key's interface while
// the provision list stays heterogeneous.
/** @public Contract for user panes. */
export function provideService<T extends object>(
  key: ServiceKey<T>,
  implementation: T,
): ServiceProvision {
  return { key, implementation };
}

/** @public Contract for user panes. */
export interface PaneHttpRequest {
  method: string;
  /** Path below the pane's HTTP root, always starting with `/`. */
  path: string;
  query: Readonly<Record<string, string>>;
  headers: Readonly<Record<string, string>>;
  /** Request body decoded as UTF-8, or null when there is none. */
  body: string | null;
}

/** @public Contract for user panes. */
export interface PaneHttpResponse {
  status?: number;
  headers?: Readonly<Record<string, string>>;
  body?: string;
  /** Base64 body for binary content. Wins over `body` when both are set. */
  bodyBase64?: string;
}

/** @public Contract for user panes. */
export type PaneMethod = (params: unknown, ctx: PaneHostContext) => unknown | Promise<unknown>;

/** The error code of a call whose params did not match the method's schema. */
/** @public Contract for user panes. */
export const INVALID_PARAMS_CODE = "INVALID_PARAMS";

// @unit sdk.method Type a pane method's params with a schema and refuse a call that breaks it
// Parses the call's params before the handler runs, so the handler sees the schema's
// type. A mismatch is an expected failure (`INVALID_PARAMS`) whose message names each
// bad field, so the client shows it instead of a generic server error.
/** @public Contract for user panes. */
export function method<S extends z.ZodType>(
  schema: S,
  handler: (params: z.infer<S>, ctx: PaneHostContext) => unknown | Promise<unknown>,
): PaneMethod {
  return (params, ctx) => {
    const parsed = schema.safeParse(params);
    if (!parsed.success) throw invalidParams(parsed.error);
    return handler(parsed.data, ctx);
  };
}

/**
 * The expected failure for params that broke a schema: one `field: problem` clause per issue.
 * The host uses it to check a call against the pane's declared `methods`, so both layers word
 * the error alike.
 * @public Contract for user panes.
 */
export function invalidParams(error: z.ZodError): PaneAdeError {
  const message = error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ` : "") + issue.message)
    .join("; ");
  return new PaneAdeError(`invalid params: ${message}`, INVALID_PARAMS_CODE);
}

/** @public Contract for user panes. */
export interface ServerPaneDefinition {
  methods?: Readonly<Record<string, PaneMethod>>;
  http?(
    request: PaneHttpRequest,
    ctx: PaneHostContext,
  ): PaneHttpResponse | Promise<PaneHttpResponse>;
  /**
   * The services this pane serves, one per id in its manifest's `provides`.
   * Each key needs a contract, which is what crosses the process boundary.
   */
  services?(
    ctx: PaneHostContext,
  ): readonly ServiceProvision[] | Promise<readonly ServiceProvision[]>;
  activate?(ctx: PaneHostContext): void | Promise<void>;
  dispose?(): void | Promise<void>;
}

// @unit sdk.define-server-pane Declare a pane's out-of-process server code
// An identity function that exists for typing and discoverability:
// the pane host imports the default export of the server entry and runs
// it in a child process, restarting it if it crashes.
/** @public Contract for user panes. */
export function defineServerPane(definition: ServerPaneDefinition): ServerPaneDefinition {
  return definition;
}
