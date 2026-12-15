import { describe, expect, test } from "bun:test";
import {
  paneCallParams,
  paneConfigParams,
  paneFailedParams,
  paneHttpParams,
  paneLogParams,
  panePublishParams,
  paneReadyParams,
  parseProtocolPayload,
  serviceCallParams,
  serviceEventParams,
  serviceSubscribeParams,
  workspaceResolveParams,
} from "./protocol.ts";
import { INVALID_PARAMS, RpcError } from "./rpc.ts";

function rejection(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

describe("parseProtocolPayload", () => {
  test("returns the parsed payload", () => {
    expect(
      parseProtocolPayload("kernel.workspaces.resolve", workspaceResolveParams, {
        workspaceId: "w1",
        path: "src/index.ts",
      }),
    ).toEqual({ workspaceId: "w1", path: "src/index.ts" });
  });

  test("rejects a missing field with the method and the path in the message", () => {
    const error = rejection(() =>
      parseProtocolPayload("kernel.workspaces.resolve", workspaceResolveParams, {
        workspaceId: "w1",
      }),
    );
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).code).toBe(INVALID_PARAMS);
    expect((error as RpcError).message).toContain("kernel.workspaces.resolve");
    expect((error as RpcError).message).toContain("path");
  });

  test("rejects a payload of the wrong type", () => {
    const error = rejection(() =>
      parseProtocolPayload("pane.service.call", serviceCallParams, {
        service: "terminal",
        method: "write",
        params: "not an array",
      }),
    );
    expect((error as RpcError).code).toBe(INVALID_PARAMS);
  });
});

describe("child protocol schemas", () => {
  test("pane.ready tolerates a child that names no services", () => {
    expect(parseProtocolPayload("pane.ready", paneReadyParams, {})).toEqual({});
    expect(parseProtocolPayload("pane.ready", paneReadyParams, { provides: ["terminal"] })).toEqual(
      { provides: ["terminal"] },
    );
  });

  test("pane.ready rejects a provides that is not a string array", () => {
    expect(() => parseProtocolPayload("pane.ready", paneReadyParams, { provides: [1] })).toThrow(
      RpcError,
    );
  });

  test("pane.failed requires a message", () => {
    expect(() => parseProtocolPayload("pane.failed", paneFailedParams, {})).toThrow(RpcError);
  });

  test("pane.log only accepts the four levels", () => {
    expect(
      parseProtocolPayload("pane.log", paneLogParams, {
        level: "warn",
        message: "slow",
      }),
    ).toEqual({ level: "warn", message: "slow" });
    expect(
      parseProtocolPayload("pane.log", paneLogParams, {
        level: "debug",
        message: "area.noisy",
        fields: { paneId: "p1" },
      }),
    ).toEqual({ level: "debug", message: "area.noisy", fields: { paneId: "p1" } });
    expect(() =>
      parseProtocolPayload("pane.log", paneLogParams, {
        level: "debug",
        message: "area.noisy",
        fields: { body: { nested: "object" } },
      }),
    ).toThrow(RpcError);
    expect(() =>
      parseProtocolPayload("pane.log", paneLogParams, {
        level: "debug",
        message: "area.noisy",
        fields: { body: "x".repeat(201) },
      }),
    ).toThrow(RpcError);
    expect(() =>
      parseProtocolPayload("pane.log", paneLogParams, {
        level: "trace",
        message: "noisy",
      }),
    ).toThrow(RpcError);
  });

  test("pane.http requires a decoded body field", () => {
    const request = {
      method: "GET",
      path: "/thing",
      query: {},
      headers: {},
      body: null,
    };
    expect(parseProtocolPayload("pane.http", paneHttpParams, { request })).toEqual({
      request,
    });
    const { body: _body, ...withoutBody } = request;
    expect(() =>
      parseProtocolPayload("pane.http", paneHttpParams, { request: withoutBody }),
    ).toThrow(RpcError);
  });

  test("a subscription id is a number", () => {
    expect(
      parseProtocolPayload("pane.service.subscribe", serviceSubscribeParams, {
        service: "terminal",
        event: "output",
        subscription: 3,
      }),
    ).toEqual({ service: "terminal", event: "output", subscription: 3 });
    expect(() =>
      parseProtocolPayload("pane.service.subscribe", serviceSubscribeParams, {
        service: "terminal",
        event: "output",
        subscription: "3",
      }),
    ).toThrow(RpcError);
  });
});

// NOTE: JSON drops a property whose value is undefined, so a payload that is "nothing" arrives with its
// key missing. Each schema below carries a value the sender may legitimately leave undefined.
describe("a payload that is undefined on the sender", () => {
  const onTheWire = (message: object): unknown => JSON.parse(JSON.stringify(message));

  test("pane.call with no params parses", () => {
    const raw = onTheWire({ method: "list", params: undefined });
    expect(parseProtocolPayload("pane.call", paneCallParams, raw).method).toBe("list");
  });

  test("pane.config with no section parses", () => {
    const raw = onTheWire({ section: undefined });
    expect(parseProtocolPayload("pane.config", paneConfigParams, raw).section).toBe(undefined);
  });

  test("pane.publish with no params parses", () => {
    const raw = onTheWire({ method: "todo.changed", params: undefined });
    expect(parseProtocolPayload("pane.publish", panePublishParams, raw).method).toBe(
      "todo.changed",
    );
  });

  test("pane.service.event with no payload parses", () => {
    const raw = onTheWire({ subscription: 1, payload: undefined });
    expect(parseProtocolPayload("pane.service.event", serviceEventParams, raw).subscription).toBe(
      1,
    );
  });
});
