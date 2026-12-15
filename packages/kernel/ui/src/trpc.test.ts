import { beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { useNotifications } from "./notifications.ts";

let failure: Error | null = null;
const mutations: string[] = [];

mock.module("@trpc/client", () => ({
  createTRPCUntypedClient: () => ({
    mutation: (path: string) => {
      mutations.push(path);
      return failure ? Promise.reject(failure) : Promise.resolve({});
    },
    query: () => Promise.resolve({}),
  }),
  httpBatchLink: () => ({}),
}));

const { setActiveClient } = await import("./active.ts");
const { createUiClient } = await import("./client.ts");
const { trpcNotify, trpcSend } = await import("./trpc.ts");

// NOTE: The free functions resolve the shell's one client; give the test its own.
setActiveClient(createUiClient());

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  failure = null;
  mutations.length = 0;
  useNotifications.getState().clear();
});

describe("trpcSend", () => {
  test("reports one failure as one toast and one log line", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    failure = new Error("boom");

    trpcSend("pane.close", { paneId: "p1" });
    await flush();

    expect(useNotifications.getState().items).toHaveLength(1);
    expect(useNotifications.getState().items[0]?.message).toBe("boom");
    expect(log).toHaveBeenCalledWith("[pane-ade] trpc.pane.close: boom", failure);
    log.mockRestore();
  });

  test("keeps the cause chain in the details", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    failure = new Error("request failed", { cause: new Error("socket closed") });

    trpcSend("pane.create", { type: "terminal", config: {} });
    await flush();

    expect(useNotifications.getState().items[0]?.message).toBe("request failed");
    expect(useNotifications.getState().items[0]?.details).toBe("request failed: socket closed");
    log.mockRestore();
  });

  test("coalesces identical failures", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    failure = new Error("same");

    trpcSend("pane.close", { paneId: "p1" });
    trpcSend("pane.close", { paneId: "p1" });
    await flush();

    expect(useNotifications.getState().items).toHaveLength(1);
    expect(useNotifications.getState().items[0]?.count).toBe(2);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  test("a warning option uses the warning level and lifetime", async () => {
    const log = spyOn(console, "warn").mockImplementation(() => {});
    const errors = spyOn(console, "error").mockImplementation(() => {});
    failure = new Error("refresh failed");

    trpcSend("pane.close", { paneId: "p1" }, { severity: "warning", key: "watch" });
    await flush();

    const item = useNotifications.getState().items[0];
    expect(item?.severity).toBe("warning");
    expect(item?.expiresAt).not.toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
    log.mockRestore();
    errors.mockRestore();
  });
});

describe("trpcNotify", () => {
  test("stays silent on failure", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    failure = new Error("boom");

    trpcNotify("pane.close", { paneId: "p1" });
    await flush();

    expect(useNotifications.getState().items).toHaveLength(0);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
