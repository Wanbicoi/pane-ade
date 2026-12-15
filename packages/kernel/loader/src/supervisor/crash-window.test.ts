import { describe, expect, test } from "bun:test";
import { CrashWindow } from "./crash-window.ts";

function window(overrides: { maxRestarts?: number; windowMs?: number } = {}): {
  crashes: CrashWindow;
  advance(ms: number): void;
} {
  let now = 0;
  return {
    crashes: new CrashWindow({
      maxRestarts: overrides.maxRestarts ?? 2,
      windowMs: overrides.windowMs ?? 1000,
      backoffMs: 250,
      now: () => now,
    }),
    advance(ms) {
      now += ms;
    },
  };
}

describe("crash window", () => {
  test("counts crashes and grows the restart delay", () => {
    const { crashes, advance } = window();
    expect(crashes.record()).toEqual({ count: 1, delay: 250, exhausted: false });
    advance(500);
    expect(crashes.record()).toEqual({ count: 2, delay: 500, exhausted: false });
    advance(400);
    expect(crashes.record()).toEqual({ count: 3, delay: 1000, exhausted: true });
  });

  test("drops crashes older than the window", () => {
    const { crashes, advance } = window({ maxRestarts: 1 });
    crashes.record();
    advance(1001);
    expect(crashes.record()).toEqual({ count: 1, delay: 250, exhausted: false });
  });

  test("a crash exactly at the window edge still counts", () => {
    const { crashes, advance } = window({ maxRestarts: 1 });
    crashes.record();
    advance(1000);
    expect(crashes.record()).toEqual({ count: 2, delay: 500, exhausted: true });
  });

  test("reset forgets the history after a deliberate restart", () => {
    const { crashes } = window();
    crashes.record();
    crashes.record();
    crashes.reset();
    expect(crashes.record()).toEqual({ count: 1, delay: 250, exhausted: false });
  });
});
