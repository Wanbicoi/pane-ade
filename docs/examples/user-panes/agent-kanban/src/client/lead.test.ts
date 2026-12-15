import { expect, test } from "bun:test";
import type { Card } from "../shared/index.ts";
import { leadCardIds } from "./lead.ts";

function card(overrides: Partial<Card>): Card {
  return {
    id: "p1:null",
    item: false,
    paneId: "p1",
    recordId: null,
    column: "c1",
    title: null,
    app: "claude",
    kind: null,
    progress: null,
    state: "working",
    place: null,
    workspaceId: null,
    ended: false,
    notes: [],
    ...overrides,
  };
}

test("a pane's own card leads over its subagents", () => {
  const sub = card({ id: "p1:s1", recordId: "s1" });
  const own = card({ id: "p1:null" });
  expect(leadCardIds([sub, own])).toEqual(new Set(["p1:null"]));
});

test("without an own card the first subagent leads", () => {
  const first = card({ id: "p1:a", recordId: "a" });
  const second = card({ id: "p1:b", recordId: "b" });
  expect(leadCardIds([first, second])).toEqual(new Set(["p1:a"]));
});

test("an ended card never leads", () => {
  expect(leadCardIds([card({ ended: true })])).toEqual(new Set());
});

test("an item stands for no pane and never leads", () => {
  const item = card({ id: "u1", item: true, paneId: null, recordId: null, state: null });
  expect(leadCardIds([item])).toEqual(new Set());
});
