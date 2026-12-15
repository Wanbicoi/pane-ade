import { describe, expect, test } from "bun:test";
import { portsForSlot, slotsForRoot } from "./ports.ts";

describe("slotsForRoot", () => {
  test("the main checkout keeps slot 0", () => {
    expect(slotsForRoot("/home/nixos/Repos/ade", false)[0]).toBe(0);
  });

  test("worktrees get a stable slot in 1..99", () => {
    const root = "/home/nixos/.herdr/worktrees/ade/image-preview";
    const first = slotsForRoot(root, true)[0];
    const second = slotsForRoot(root, true)[0];
    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(99);
  });

  test("different worktree paths usually get different slots", () => {
    const a = slotsForRoot("/home/nixos/.herdr/worktrees/ade/image-preview", true)[0];
    const b = slotsForRoot("/home/nixos/.herdr/worktrees/ade/media", true)[0];
    expect(a).not.toBe(b);
  });

  test("starts at the checkout's own slot and wraps", () => {
    const root = "/home/nixos/.herdr/worktrees/ade/image-preview";
    const slots = slotsForRoot(root, true);
    expect(slots).toHaveLength(99);
    expect(slots).not.toContain(0);
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots[0]).toBe(slotsForRoot(root, true)[0]);
  });

  test("the main checkout probes 0 first, then every worktree slot", () => {
    const slots = slotsForRoot("/home/nixos/Repos/ade", false);
    expect(slots[0]).toBe(0);
    expect(slots).toHaveLength(100);
    expect(new Set(slots).size).toBe(slots.length);
  });
});

describe("portsForSlot", () => {
  test("maps slot 0 to the documented defaults", () => {
    expect(portsForSlot(0)).toEqual({ api: 4780, ui: 5173 });
  });

  test("API and UI ranges never overlap", () => {
    const last = portsForSlot(99);
    expect(last).toEqual({ api: 4879, ui: 5272 });
    expect(last.api).toBeLessThan(5173);
  });
});
