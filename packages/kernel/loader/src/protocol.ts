/*
 * NOTE: The child-process protocol as schemas. Both ends of stdio parse the payloads
 * they receive with these, so a malformed message becomes an RPC error naming
 * the method instead of `undefined` reaching a handler. The JSON-RPC envelope
 * itself stays tolerant: unknown methods and non-protocol lines are ignored or
 * answered with "method not found", exactly as before.
 */
import { LOG_LEVELS } from "@pane-ade/core/logger";
import type { PaneHttpRequest, PaneHttpResponse } from "@pane-ade/sdk/server";
import { z } from "zod";
import { INVALID_PARAMS, RpcError } from "./rpc.ts";

export const serviceCallParams = z.object({
  service: z.string(),
  method: z.string(),
  params: z.array(z.unknown()),
});

export const serviceSubscribeParams = z.object({
  service: z.string(),
  event: z.string(),
  subscription: z.number(),
});

export const serviceUnsubscribeParams = z.object({ subscription: z.number() });

/**
 * NOTE: A value the sender may leave undefined. JSON drops a property whose value is undefined, and zod
 * treats a bare `z.unknown()` key as required, so the value must be optional to survive the wire.
 */
const wireValue = z.unknown().optional();

export const paneCallParams = z.object({ method: z.string(), params: wireValue });

const paneHttpRequestSchema = z.object({
  method: z.string(),
  path: z.string(),
  query: z.record(z.string(), z.string()),
  headers: z.record(z.string(), z.string()),
  body: z.string().nullable(),
}) satisfies z.ZodType<PaneHttpRequest>;

export const paneHttpParams = z.object({ request: paneHttpRequestSchema });

export const paneHttpResponseSchema = z.object({
  status: z.number().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
  bodyBase64: z.string().optional(),
}) satisfies z.ZodType<PaneHttpResponse>;

export const paneConfigParams = z.object({ section: wireValue });

export const paneClosedParams = z.object({ paneId: z.string() });

export const paneReadyParams = z.object({ provides: z.array(z.string()).optional() });

export const paneFailedParams = z.object({ message: z.string() });

export const panePublishParams = z.object({ method: z.string(), params: wireValue });

export const paneLogParams = z.object({
  level: z.enum(LOG_LEVELS),
  message: z.string(),
  /** NOTE: Flat ids and states: a log line is searched by them, never read for a body. */
  fields: z
    .record(z.string(), z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))
    .optional(),
});

export const serviceEventParams = z.object({
  subscription: z.number(),
  payload: wireValue,
});

export const serviceResyncParams = z.object({ service: z.string() });

export const workspaceResolveParams = z.object({
  workspaceId: z.string(),
  path: z.string(),
});

export const serviceParams = z.object({ service: z.string() });

// @unit loader.parse-protocol-payload Parse one protocol payload, rejecting it with an RPC error naming the method
// Handlers only ever see a value their schema accepted, so no cast
// stands between the wire and the code that reads it.
export function parseProtocolPayload<T>(method: string, schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  throw new RpcError(`${method}: ${where}${issue?.message ?? "invalid payload"}`, INVALID_PARAMS);
}
