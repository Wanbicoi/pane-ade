import { expect, mock, test } from "bun:test";
import type { PaneHostContext } from "@pane-ade/sdk/server";

// The contracts package is not linked into node_modules here, and only the service id is used.
mock.module("@pane-ade/contracts/agents", () => ({ AGENTS: "agents" }));
const { default: server } = await import("./index.ts");

// A failed sync must log its cause in the message: a field over 200 characters would be rejected
// by the kernel and the line lost.
test("a failed sync logs its cause in the message, with no fields", async () => {
  const cause = "x".repeat(300);
  const errors: unknown[][] = [];
  let onError: () => void = () => {};
  const logged = new Promise<void>((resolve) => {
    onError = resolve;
  });
  const ctx = {
    services: {
      get: () => ({ list: async () => [], onChange: () => () => {} }),
    },
    onServiceResync: () => {},
    publish: () => {},
    log: (...args: unknown[]) => {
      if (args[0] !== "error") return;
      errors.push(args);
      onError();
    },
    openDatabase: async () => {
      throw new Error(cause);
    },
  } as unknown as PaneHostContext;

  server.activate?.(ctx);
  await logged;

  expect(errors).toEqual([["error", `sync failed: Error: ${cause}`]]);
});
