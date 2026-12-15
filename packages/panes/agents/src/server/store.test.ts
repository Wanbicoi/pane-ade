/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { parseAgentRecordRow } from "./store.ts";

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "p1:a",
    pane_id: "p1",
    record_id: "a",
    app: "claude",
    title: "build",
    msg: null,
    kind: "permission",
    progress: 40,
    state: "blocked",
    first_seen_at: 1,
    last_seen_at: 2,
    ...overrides,
  };
}

describe("parseAgentRecordRow", () => {
  test("parses a stored row", () => {
    expect(parseAgentRecordRow(row())).toMatchObject({
      id: "p1:a",
      kind: "permission",
      state: "blocked",
      progress: 40,
    });
  });

  test("keeps a null kind and progress", () => {
    expect(parseAgentRecordRow(row({ kind: null, progress: null }))).toMatchObject({
      kind: null,
      progress: null,
    });
  });

  test("rejects a state or kind this version does not know", () => {
    expect(parseAgentRecordRow(row({ state: "sleeping" }))).toBeNull();
    expect(parseAgentRecordRow(row({ kind: "weather" }))).toBeNull();
  });
});
