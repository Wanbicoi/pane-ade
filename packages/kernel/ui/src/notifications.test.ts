import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createNotificationStore, reportError, useNotifications } from "./notifications.ts";

function makeStore() {
  let current = 0;
  const store = createNotificationStore(() => current);
  return {
    store,
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}

describe("notification store", () => {
  test("an error is sticky and needs no details when the message has no cause", () => {
    const { store } = makeStore();
    store.getState().notify({ message: "boom" });

    const item = store.getState().items[0];
    expect(item?.severity).toBe("error");
    expect(item?.message).toBe("boom");
    expect(item?.details).toBeNull();
    expect(item?.expiresAt).toBeNull();
  });

  test("warnings last six seconds and info lasts four", () => {
    const { store, advance } = makeStore();
    store.getState().notify({ message: "warn", severity: "warning" });
    store.getState().notify({ message: "note", severity: "info" });

    expect(store.getState().items[0]?.expiresAt).toBe(6000);
    expect(store.getState().items[1]?.expiresAt).toBe(4000);

    advance(3999);
    store.getState().sweep(3999);
    expect(store.getState().items).toHaveLength(2);

    store.getState().sweep(4000);
    expect(store.getState().items.map((item) => item.message)).toEqual(["warn"]);

    store.getState().sweep(6000);
    expect(store.getState().items).toHaveLength(0);
  });

  test("an explicit timeout overrides the severity default", () => {
    const { store } = makeStore();
    store.getState().notify({ message: "short", severity: "error", timeoutMs: 1500 });
    expect(store.getState().items[0]?.expiresAt).toBe(1500);
  });

  test("a repeated key coalesces, keeps the first text, and counts", () => {
    const { store } = makeStore();
    const first = store.getState().notify({
      message: "first",
      details: "first: cause",
      key: "group",
    });
    const second = store.getState().notify({
      message: "second",
      details: "second: cause",
      key: "group",
    });

    expect(second).toBe(first);
    expect(store.getState().items).toHaveLength(1);
    expect(store.getState().items[0]?.message).toBe("first");
    expect(store.getState().items[0]?.details).toBe("first: cause");
    expect(store.getState().items[0]?.count).toBe(2);
  });

  test("different messages do not merge unless the key says so", () => {
    const { store } = makeStore();
    store.getState().notify({ message: "one" });
    store.getState().notify({ message: "two" });

    expect(store.getState().items).toHaveLength(2);
  });

  test("the fifth item evicts the oldest overall", () => {
    const { store } = makeStore();
    for (const message of ["one", "two", "three", "four", "five"]) {
      store.getState().notify({ message });
    }

    expect(store.getState().items.map((item) => item.message)).toEqual([
      "two",
      "three",
      "four",
      "five",
    ]);
  });

  test("a dismissed key is suppressed for one second", () => {
    const { store, advance } = makeStore();
    const id = store.getState().notify({ message: "gone" });
    if (id === null) throw new Error("expected a notification id");
    store.getState().dismiss(id);

    advance(500);
    expect(store.getState().notify({ message: "gone" })).toBeNull();
    expect(store.getState().items).toHaveLength(0);

    advance(501);
    expect(store.getState().notify({ message: "gone" })).not.toBeNull();
    expect(store.getState().items).toHaveLength(1);
  });

  test("an expired key is also suppressed for one second", () => {
    const { store, advance } = makeStore();
    store.getState().notify({ message: "slow", severity: "warning" });

    advance(6000);
    store.getState().sweep(6000);
    expect(store.getState().notify({ message: "slow", severity: "warning" })).toBeNull();

    advance(1001);
    expect(store.getState().notify({ message: "slow", severity: "warning" })).not.toBeNull();
  });

  test("pausing freezes timed items and resuming keeps their remaining time", () => {
    const { store } = makeStore();
    store.getState().notify({ message: "warn", severity: "warning" });

    store.getState().pause(1000);
    expect(store.getState().items[0]?.expiresAt).toBeNull();

    store.getState().sweep(9000);
    expect(store.getState().items).toHaveLength(1);

    store.getState().resume(10000);
    expect(store.getState().items[0]?.expiresAt).toBe(15000);

    store.getState().sweep(14999);
    expect(store.getState().items).toHaveLength(1);

    store.getState().sweep(15000);
    expect(store.getState().items).toHaveLength(0);
  });

  test("an item added while paused gets its full time on resume", () => {
    const { store } = makeStore();
    store.getState().pause(1000);
    store.getState().notify({ message: "warn", severity: "warning" });
    expect(store.getState().items[0]?.expiresAt).toBeNull();

    store.getState().resume(1000);
    expect(store.getState().items[0]?.expiresAt).toBe(7000);
  });

  test("summary and details are capped and equal text drops the details", () => {
    const { store } = makeStore();
    store.getState().notify({
      message: "x".repeat(300),
      details: "y".repeat(5000),
    });

    const item = store.getState().items[0];
    expect(item?.message).toHaveLength(200);
    expect(item?.details).toHaveLength(4096);

    store.getState().clear();
    store.getState().notify({ message: "same", details: "same" });
    expect(store.getState().items[0]?.details).toBeNull();
  });
});

describe("reportError", () => {
  beforeEach(() => {
    useNotifications.getState().clear();
  });

  test("uses the outer message for the summary and the full chain for the details", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("outer", { cause: new Error("inner") });

    const id = reportError(error, { source: "test.operation" });
    const item = useNotifications.getState().items[0];

    expect(id).not.toBeNull();
    expect(item?.message).toBe("outer");
    expect(item?.details).toBe("outer: inner");
    expect(log).toHaveBeenCalledWith("[pane-ade] test.operation: outer: inner", error);
    log.mockRestore();
  });

  test("a non-Error value uses the full message and has no details", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    reportError("plain failure", { source: "test" });

    const item = useNotifications.getState().items[0];
    expect(item?.message).toBe("plain failure");
    expect(item?.details).toBeNull();
    log.mockRestore();
  });

  test("a warning logs at warn and uses the warning lifetime", () => {
    const log = spyOn(console, "warn").mockImplementation(() => {});
    reportError(new Error("slow"), { severity: "warning", source: "test" });

    const item = useNotifications.getState().items[0];
    expect(item?.severity).toBe("warning");
    expect(item?.expiresAt).not.toBeNull();
    expect(log).toHaveBeenCalledWith("[pane-ade] test: slow", expect.any(Error));
    log.mockRestore();
  });

  test("a repeated failure coalesces the toast but logs each occurrence", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    reportError(new Error("same"), { source: "test" });
    reportError(new Error("same"), { source: "test" });

    expect(useNotifications.getState().items).toHaveLength(1);
    expect(useNotifications.getState().items[0]?.count).toBe(2);
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  test("a multi-line outer message keeps only its first line in the summary", () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    reportError(new Error("first line\nsecond line"), { source: "test" });

    const item = useNotifications.getState().items[0];
    expect(item?.message).toBe("first line");
    expect(item?.details).toBe("first line\nsecond line");
    log.mockRestore();
  });
});
