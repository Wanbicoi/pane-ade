import type { PaneMethodSchemas } from "@pane-ade/sdk";
import { invalidParams } from "@pane-ade/sdk/server";
import type { UserPane } from "./load.ts";

// @unit loader.call-pane-method Run one method on a user pane's server, checked both ways
// The HTTP route and the control plane share it, so a caller gets the same schema checks.
export async function callPaneMethod(
  pane: UserPane,
  method: string,
  params: unknown,
): Promise<unknown> {
  const server = pane.server;
  if (!server) throw new Error(`pane ${pane.descriptor.id} has no server`);
  const schemas = pane.methodSchemas();
  // @call loader.check-call-params Refuse a call whose params break the method's declared schema
  checkCallParams(schemas, method, params);
  const result = (await server.call(method, params)) ?? null;
  // @call loader.check-call-result Refuse a result that breaks the method's declared schema
  checkCallResult(schemas, method, result);
  return result;
}

// @unit loader.check-call-params Refuse a call whose params break the method's declared schema
// A method the pane gave no schema, and a schema-less one, pass through: the pane
// still owns what it did not declare. The failure is expected (the caller's mistake).
function checkCallParams(
  schemas: PaneMethodSchemas | undefined,
  method: string,
  params: unknown,
): void {
  const schema = schemas?.[method]?.params;
  if (!schema) return;
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw invalidParams(parsed.error);
}

// @unit loader.check-call-result Refuse a result that breaks the method's declared schema
// The pane returned it, so a mismatch is the pane's bug, not the caller's: it throws a plain
// error, which the route logs and answers with a generic 500.
function checkCallResult(
  schemas: PaneMethodSchemas | undefined,
  method: string,
  result: unknown,
): void {
  const schema = schemas?.[method]?.result;
  if (!schema) return;
  const parsed = schema.safeParse(result ?? null);
  if (!parsed.success) {
    throw new Error(`${method} returned a result that breaks its schema: ${parsed.error.message}`);
  }
}
