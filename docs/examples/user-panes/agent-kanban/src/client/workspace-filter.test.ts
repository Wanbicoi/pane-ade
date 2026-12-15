import { expect, test } from "bun:test";
import { showsCard } from "./workspace-filter.ts";

test("nothing ticked shows every card, items included", () => {
  expect(showsCard({ workspaceId: "w1" }, new Set())).toBe(true);
  expect(showsCard({ workspaceId: null }, new Set())).toBe(true);
});

test("ticked workspaces show only their own cards", () => {
  const chosen = new Set(["w1", "w2"]);
  expect(showsCard({ workspaceId: "w2" }, chosen)).toBe(true);
  expect(showsCard({ workspaceId: "w3" }, chosen)).toBe(false);
});

test("a card with no workspace is hidden while a filter is on", () => {
  expect(showsCard({ workspaceId: null }, new Set(["w1"]))).toBe(false);
});
