import { describe, expect, test } from "bun:test";
import { SubagentModel } from "./subagents.ts";

describe("the subagent model", () => {
  test("an announcement names the child and what it reports", () => {
    const model = new SubagentModel();
    const announced = model.announce("s1", {
      sessionId: "c1",
      title: "Find callers",
      description: "Looks for them",
      capabilities: { cancel: {} },
      state: { state: "running" },
      cwd: "/work/app",
    });
    expect(announced).toEqual({
      sessionId: "c1",
      parentSessionId: "s1",
      title: "Find callers",
      description: "Looks for them",
      state: "running",
      cancellable: true,
      cwd: "/work/app",
      configOptions: [],
    });
    expect(model.isChild("c1")).toBe(true);
    expect(model.isChild("s1")).toBe(false);
    expect(model.list()).toEqual([announced]);
  });

  test("a later announcement patches only the fields it names; null clears one", () => {
    const model = new SubagentModel();
    model.announce("s1", {
      sessionId: "c1",
      title: "Find callers",
      description: "Looks for them",
      capabilities: { cancel: {} },
      state: { state: "running" },
    });
    model.announce("s1", { sessionId: "c1", state: { state: "idle" } });
    expect(model.get("c1")).toMatchObject({
      title: "Find callers",
      description: "Looks for them",
      state: "idle",
      cancellable: true,
    });

    model.announce("s1", { sessionId: "c1", description: null, state: null });
    expect(model.get("c1")).toEqual({
      sessionId: "c1",
      parentSessionId: "s1",
      title: "Find callers",
      cancellable: true,
      configOptions: [],
    });
  });

  test("cancel is offered only while the child's capabilities name it", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1", capabilities: { cancel: {} } });
    model.announce("s1", { sessionId: "c2" });
    expect(model.cancellable("c1")).toBe(true);
    expect(model.cancellable("c2")).toBe(false);

    model.announce("s1", { sessionId: "c1", capabilities: null });
    expect(model.cancellable("c1")).toBe(false);
    expect(model.cancellable("nobody")).toBe(false);
  });

  test("a child's settings are kept for the viewer, and only for a known child", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    const model1 = {
      id: "model",
      type: "select" as const,
      name: "Model",
      current: "opus",
      values: [{ value: "opus", name: "Opus" }],
    };
    model.setConfigOptions("c1", [model1]);
    model.setConfigOptions("nobody", [model1]);
    expect(model.get("c1")?.configOptions).toEqual([model1]);
    // A later announcement patches what it reports and keeps the settings.
    model.announce("s1", { sessionId: "c1", title: "Find callers" });
    expect(model.get("c1")?.configOptions).toEqual([model1]);
    expect(model.get("nobody")).toBeUndefined();
  });

  test("the chat's prompt to a child is the child's first user message", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    const prompt = model.apply("c1", {
      sessionUpdate: "session_message",
      messageId: "p1",
      senderSessionId: "s1",
      recipientSessionId: "c1",
      content: [{ type: "text", text: "Find callers of parseConfig" }],
    });
    expect(prompt).toMatchObject({
      kind: "message",
      role: "user",
      text: "Find callers of parseConfig",
    });
    expect(model.snapshot("c1")?.entries).toHaveLength(1);
    // A message the chat sent elsewhere is not the child's.
    expect(
      model.apply("c1", {
        sessionUpdate: "session_message",
        messageId: "p2",
        senderSessionId: "s1",
        recipientSessionId: "c2",
        content: [{ type: "text", text: "not for c1" }],
      }),
    ).toBeUndefined();
  });

  test("a prompt that streams in chunks after its message reaches the child's transcript", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    model.apply("c1", {
      sessionUpdate: "session_message",
      messageId: "p3",
      senderSessionId: "s1",
      recipientSessionId: "c1",
    });
    model.apply("c1", {
      sessionUpdate: "session_message_chunk",
      messageId: "p3",
      content: { type: "text", text: "Find " },
    });
    const last = model.apply("c1", {
      sessionUpdate: "session_message_chunk",
      messageId: "p3",
      content: { type: "text", text: "callers" },
    });
    expect(last).toMatchObject({ kind: "message", role: "user", text: "Find callers" });
  });

  test("chunks that arrive before their prompt are kept, and the prompt shows the full text", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    expect(
      model.apply("c1", {
        sessionUpdate: "session_message_chunk",
        messageId: "p4",
        content: { type: "text", text: "Find " },
      }),
    ).toBeUndefined();
    model.apply("c1", {
      sessionUpdate: "session_message_chunk",
      messageId: "p4",
      content: { type: "text", text: "callers" },
    });
    const prompt = model.apply("c1", {
      sessionUpdate: "session_message",
      messageId: "p4",
      senderSessionId: "s1",
      recipientSessionId: "c1",
    });
    expect(prompt).toMatchObject({ kind: "message", role: "user", text: "Find callers" });
    const after = model.apply("c1", {
      sessionUpdate: "session_message_chunk",
      messageId: "p4",
      content: { type: "text", text: " in src" },
    });
    expect(after).toMatchObject({ kind: "message", role: "user", text: "Find callers in src" });
    expect(model.snapshot("c1")?.entries).toMatchObject([
      { kind: "message", role: "user", text: "Find callers in src" },
    ]);
  });

  test("a message the child sent is its own agent message, on its own session", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    // The child's report to the chat: the sender's outgoing view, on the child's session.
    const report = model.apply("c1", {
      sessionUpdate: "session_message",
      messageId: "h1",
      senderSessionId: "c1",
      recipientSessionId: "s1",
      recipientMessageId: "h1",
      content: [{ type: "text", text: "Done: three callers" }],
    });
    expect(report).toMatchObject({ kind: "message", role: "agent", text: "Done: three callers" });
    expect(model.snapshot("c1")?.entries).toMatchObject([
      { kind: "message", role: "agent", text: "Done: three callers" },
    ]);
  });

  test("a child's updates build its own transcript, and only for a known child", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    const first = model.apply("c1", {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "found " },
    });
    const next = model.apply("c1", {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "three" },
    });
    expect(first?.kind).toBe("message");
    expect(next).toMatchObject({ kind: "message", text: "found three" });
    expect(model.apply("nobody", { sessionUpdate: "plan", entries: [] })).toBeUndefined();

    expect(model.snapshot("c1")?.entries.length).toBe(1);
    expect(model.snapshot("c1")?.entries[0]).toEqual(next);
    expect(model.snapshot("nobody")).toBeUndefined();
  });

  test("clearing the model forgets every child and its transcript", () => {
    const model = new SubagentModel();
    model.announce("s1", { sessionId: "c1" });
    model.apply("c1", {
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: "x" },
    });
    model.clear();
    expect(model.list()).toEqual([]);
    expect(model.isChild("c1")).toBe(false);
    expect(model.snapshot("c1")).toBeUndefined();
  });
});
