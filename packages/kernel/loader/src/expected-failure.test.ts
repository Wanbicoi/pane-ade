import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { expectedFailureIn, expectedFailureOut } from "./expected-failure.ts";
import { RpcError } from "./rpc.ts";

describe("expected failures across a pane's process", () => {
  test("a pane's PaneAdeError keeps its message on the host side", () => {
    const sent = expectedFailureOut(new PaneAdeError("Set JIRA_API_TOKEN before starting"));
    expect(sent).toBeInstanceOf(RpcError);
    const received = expectedFailureIn(sent);
    expect(received).toBeInstanceOf(PaneAdeError);
    expect((received as PaneAdeError).message).toBe("Set JIRA_API_TOKEN before starting");
  });

  test("a plain error is a bug, so it is not sent as an expected failure", () => {
    expect(expectedFailureOut(new Error("boom"))).toBeUndefined();
  });

  test("a failure that did not come from a pane passes through unchanged", () => {
    const other = new RpcError("unknown method", -32601);
    expect(expectedFailureIn(other)).toBe(other);
  });
});
