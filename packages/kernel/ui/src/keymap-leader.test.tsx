import { afterEach, describe, expect, test } from "bun:test";
import type { KeymapConfig } from "@pane-ade/core";
import { cleanup, renderHook } from "@testing-library/react";
import { isLeaderEscape, useKeymap } from "./keymap.ts";
import { ClientProvider, createTestRuntime } from "./test-support.ts";

function mount(keymap: KeymapConfig, commands: Record<string, () => void> = {}): void {
  const runtime = createTestRuntime([], { commands });
  renderHook(() => useKeymap(keymap), {
    wrapper: ({ children }) => <ClientProvider runtime={runtime}>{children}</ClientProvider>,
  });
}

const config: KeymapConfig = { leader: "ctrl+b", timeoutMs: 1500, bindings: {} };

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...init });
  window.dispatchEvent(event);
  return event;
}

describe("a repeated leader", () => {
  afterEach(cleanup);

  test("the second leader is not prevented", () => {
    mount(config);
    press("b", { ctrlKey: true });

    const second = press("b", { ctrlKey: true });

    expect(second.defaultPrevented).toBe(false);
  });

  test("the second leader is marked as an escape", () => {
    mount(config);
    press("b", { ctrlKey: true });

    const second = press("b", { ctrlKey: true });

    expect(isLeaderEscape(second)).toBe(true);
  });

  test("the first leader is swallowed and not marked", () => {
    mount(config);

    const first = press("b", { ctrlKey: true });

    expect(first.defaultPrevented).toBe(true);
    expect(isLeaderEscape(first)).toBe(false);
  });

  test("a third press starts a new sequence", () => {
    mount(config);
    press("b", { ctrlKey: true });
    press("b", { ctrlKey: true });

    const third = press("b", { ctrlKey: true });

    expect(third.defaultPrevented).toBe(true);
    expect(isLeaderEscape(third)).toBe(false);
  });

  test("an unbound other key is swallowed, not escaped", () => {
    mount(config);
    press("b", { ctrlKey: true });

    const other = press("z");

    expect(other.defaultPrevented).toBe(true);
    expect(isLeaderEscape(other)).toBe(false);
  });

  test("an explicit binding on the pair wins", () => {
    const bound: KeymapConfig = {
      ...config,
      bindings: { "ctrl+b ctrl+b": { command: "nothing.here" } },
    };
    mount(bound);
    press("b", { ctrlKey: true });

    const second = press("b", { ctrlKey: true });

    expect(second.defaultPrevented).toBe(true);
    expect(isLeaderEscape(second)).toBe(false);
  });
});

describe("a sequence of more than one chord after the leader", () => {
  afterEach(cleanup);

  const bound: KeymapConfig = {
    ...config,
    bindings: {
      "ctrl+b f f": { command: "demo.files" },
      "ctrl+b f w": { command: "demo.workspaces" },
      "ctrl+b u shift+r": { command: "demo.rename" },
    },
  };

  test("runs the command once the whole sequence is typed", () => {
    const ran: string[] = [];
    mount(bound, {
      "demo.files": () => ran.push("files"),
      "demo.rename": () => ran.push("rename"),
    });

    press("b", { ctrlKey: true });
    const middle = press("f");
    press("f");
    press("b", { ctrlKey: true });
    press("u");
    press("R", { shiftKey: true });

    expect(middle.defaultPrevented).toBe(true);
    expect(ran).toEqual(["files", "rename"]);
  });

  test("a chord that leaves the sequence ends it without running anything", () => {
    const ran: string[] = [];
    mount(bound, { "demo.files": () => ran.push("files") });

    press("b", { ctrlKey: true });
    press("f");
    press("z");
    press("f");

    expect(ran).toEqual([]);
  });
});
