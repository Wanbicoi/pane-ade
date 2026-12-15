import { describe, expect, test } from "bun:test";
import type { AcpEntry } from "../shared/index.ts";
import {
  editChange,
  groupTranscript,
  isRunning,
  summarizeActivity,
  type ToolEntry,
} from "./activity.ts";

const message = (id: string): AcpEntry => ({ kind: "message", id, role: "agent", text: id });

const tool = (id: string, extra: Partial<ToolEntry> = {}): ToolEntry => ({
  kind: "tool",
  id,
  title: id,
  toolKind: "read",
  status: "completed",
  content: [],
  paths: [],
  ...extra,
});

const edit = (id: string, path: string, oldText: string | null, newText: string): ToolEntry =>
  tool(id, { toolKind: "edit", content: [{ type: "diff", path, oldText, newText }] });

describe("groupTranscript", () => {
  test("a run of tool calls is one block, between the messages that bound it", () => {
    const items = groupTranscript([message("m1"), tool("a"), tool("b"), message("m2"), tool("c")]);
    expect(
      items.map((item) =>
        item.kind === "entry"
          ? item.entry.id
          : item.calls.map((call) => (call.kind === "tool" ? call.id : call.entry.id)).join("+"),
      ),
    ).toEqual(["m1", "a+b", "m2", "c"]);
  });

  test("a permission prompt or a question ends a run, so it is never inside a block", () => {
    const prompt: AcpEntry = { kind: "permission", id: "p", title: "Run", options: [] };
    const question: AcpEntry = { kind: "question", id: "q", message: "Which?", fields: [] };
    const items = groupTranscript([tool("a"), prompt, tool("b"), question, tool("c")]);
    expect(items.map((item) => item.kind)).toEqual([
      "activity",
      "entry",
      "activity",
      "entry",
      "activity",
    ]);
  });

  test("a block is named by its first call, so it keeps its place as the run grows", () => {
    const before = groupTranscript([tool("a")]);
    const after = groupTranscript([tool("a"), tool("b")]);
    expect(before[0]?.kind === "activity" && before[0].id).toBe("a");
    expect(after[0]?.kind === "activity" && after[0].id).toBe("a");
  });

  test("an empty transcript has no items", () => {
    expect(groupTranscript([])).toEqual([]);
  });
});

describe("summarizeActivity", () => {
  test("counts the calls, the failures and the files edited, and names the latest call", () => {
    const summary = summarizeActivity([
      tool("a"),
      edit("b", "src/x.ts", "1", "2"),
      edit("c", "src/x.ts", "2", "3"),
      tool("d", { status: "failed" }),
    ]);
    expect(summary).toMatchObject({ count: 4, failed: 1, running: false, files: 1 });
    expect(summary.latest.kind === "tool" && summary.latest.id).toBe("d");
  });

  test("a subagent message is one call in the block, named from the chat's record", () => {
    const items = groupTranscript(
      [
        tool("a"),
        {
          kind: "subagent",
          id: "m:1",
          sessionId: "c1",
          direction: "sent",
          text: "Find callers",
        },
      ],
      { title: () => "Find callers", state: () => "running", stateLabel: () => "Running" },
    );
    const block = items[0];
    if (block?.kind !== "activity") throw new Error("expected one activity block");
    expect(items).toHaveLength(1);
    // The running subagent spins on its own row; the block's summary still counts tool calls only.
    expect(summarizeActivity(block.calls)).toMatchObject({ count: 2, running: false });
    expect(block.calls[1]).toMatchObject({
      kind: "subagent",
      title: "Find callers",
      running: true,
    });
    expect(block.calls[0] && isRunning(block.calls[0])).toBe(false);
  });

  test("a subagent is running only while it reports the running state", () => {
    const sent = (id: string) => ({
      kind: "subagent" as const,
      id,
      sessionId: id,
      direction: "sent" as const,
      text: "go",
    });
    const names = (state: string | undefined) => ({
      title: () => "Find callers",
      state: () => state,
      stateLabel: () => state,
    });
    const block = (state: string | undefined) => {
      const items = groupTranscript([sent("c1")], names(state));
      const first = items[0];
      if (first?.kind !== "activity") throw new Error("expected one activity block");
      return first.calls[0];
    };
    expect(block("running")).toMatchObject({ running: true });
    for (const state of ["idle", "requires_action", undefined]) {
      expect(block(state)).toMatchObject({ running: false });
    }
  });

  test("a call that has not finished makes the block running", () => {
    expect(summarizeActivity([tool("a"), tool("b", { status: "in_progress" })]).running).toBe(true);
    expect(summarizeActivity([tool("a", { status: "pending" })]).running).toBe(true);
    expect(summarizeActivity([tool("a")]).running).toBe(false);
  });

  test("two different files are two files", () => {
    expect(
      summarizeActivity([edit("a", "x.ts", null, "1"), edit("b", "y.ts", null, "1")]).files,
    ).toBe(2);
  });
});

describe("editChange", () => {
  test("counts the lines added and removed, not the size of both texts", () => {
    expect(editChange(edit("a", "f.ts", "a\nb\nc", "a\nB\nc\nd"))).toEqual({
      added: 2,
      removed: 1,
    });
  });

  test("a new file is all added", () => {
    expect(editChange(edit("a", "f.ts", null, "x\ny\n"))).toEqual({ added: 2, removed: 0 });
  });

  test("a call with no diff edited nothing", () => {
    expect(editChange(tool("a"))).toBeNull();
  });
});
