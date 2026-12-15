import type {
  PaneMethodParams,
  PaneMethodResult,
  PaneMethodSchema,
  PaneMethodSchemas,
} from "@pane-ade/sdk";
import type { z } from "zod";

// @unit ui.call-user-pane Call a method on a user pane's server process
// User panes run their server code out of process, so there is no
// typed tRPC client for them. This posts `{ method, params }` to the pane
// route and returns the JSON result. An expected failure carries its message;
// a bug in the pane's server goes to the log and reaches the
// client as a generic error.
export async function callPane<T = unknown>(
  panePackageId: string,
  method: string,
  params?: unknown,
): Promise<T> {
  const response = await fetch(`/api/user-panes/${encodeURIComponent(panePackageId)}/call`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, params }),
  });
  const raw: unknown = await response.json().catch(() => ({}));
  const body = isRecord(raw) ? raw : {};
  if (!response.ok) {
    const error = typeof body.error === "string" ? body.error : undefined;
    throw new Error(error ?? `${panePackageId}.${method} failed`);
  }
  // rules: TS-04 exception — a user pane's method result is typed by the
  // caller because the pane owns its shape; remove when user panes
  // publish a schema for each method.
  return body.result as T;
}

/** The arguments after the method name: the params when the method declares them, none otherwise. */
type CallArgs<S extends PaneMethodSchema> = S extends { readonly params: z.ZodType }
  ? [params: PaneMethodParams<S>]
  : [];

/** A pane's server, typed by the `methods` it declares in its shared entry. */
interface PaneClient<M extends PaneMethodSchemas> {
  call<K extends keyof M & string>(
    method: K,
    ...args: CallArgs<M[K]>
  ): Promise<PaneMethodResult<M[K]>>;
}

// @unit ui.pane-client Call a user pane's methods with the types its schemas declare
// `paneClient<typeof methods>(id)` takes the pane's `methods` map by a type-only import, so
// a call checks its method name and params at compile time. The host has already checked
// the result against the same schema, which is why the result is typed without a parse.
export function paneClient<M extends PaneMethodSchemas>(panePackageId: string): PaneClient<M> {
  return {
    async call(method, ...args) {
      // rules: TS-04 exception — the host checked this result against the pane's declared schema, but the browser holds only its type; remove when the client can import the schema as a value without bundling server code.
      return (await callPane(panePackageId, method, args[0])) as PaneMethodResult<M[typeof method]>;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// @unit ui.report-user-pane-error Send a pane's browser-side error to the server log
// `diagnostics.log` is where an agent editing a pane looks, so a
// client load or render failure must land there, not only in the console.
export function reportPaneError(panePackageId: string, message: string): void {
  void fetch(`/api/user-panes/${encodeURIComponent(panePackageId)}/report`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  }).catch(() => {});
}
