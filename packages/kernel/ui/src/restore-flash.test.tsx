import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useRestoreFlash } from "./restore-flash.ts";
import { ClientProvider, createTestRuntime } from "./test-support.ts";

const NOW = 1_700_000_000_000;

beforeEach(() => {
  jest.useFakeTimers();
  setSystemTime(new Date(NOW));
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  setSystemTime();
});

function mount() {
  const runtime = createTestRuntime([]);
  const hook = renderHook(() => useRestoreFlash("p1"), {
    wrapper: ({ children }) => <ClientProvider runtime={runtime}>{children}</ClientProvider>,
  });
  const restore = (restoredAt: number): void =>
    act(() => runtime.client.store.getState().setView("p1", { view: 1, restoredAt }));
  return { ...hook, restore };
}

describe("useRestoreFlash", () => {
  test("is off until a restore stamps the view", () => {
    const { result } = mount();

    expect(result.current).toBe(false);
  });

  test("turns on for a restore that just happened and off again when its time runs out", () => {
    const { result, restore } = mount();

    restore(NOW - 1100);
    expect(result.current).toBe(true);

    act(() => jest.advanceTimersByTime(450));
    expect(result.current).toBe(false);
  });

  test("ignores a stamp that is already old", () => {
    const { result, restore } = mount();

    restore(NOW - 10_000);

    expect(result.current).toBe(false);
  });
});
