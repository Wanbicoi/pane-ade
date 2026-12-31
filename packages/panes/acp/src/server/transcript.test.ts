import { describe, expect, test } from "bun:test";
import { Transcript } from "./transcript.ts";

const text = (value: string) => ({ type: "text" as const, text: value });

describe("transcript", () => {
  test("chunks of one role merge into one entry and a new role starts another", () => {
    const transcript = new Transcript();
    transcript.apply({ sessionUpdate: "agent_message_chunk", content: text("a") });
    const merged = transcript.apply({ sessionUpdate: "agent_message_chunk", content: text("b") });
    transcript.apply({ sessionUpdate: "agent_thought_chunk", content: text("hm") });
    expect(merged).toMatchObject({ kind: "message", role: "agent", text: "ab" });
    expect(transcript.list().map((entry) => entry.kind === "message" && entry.role)).toEqual([
      "agent",
      "thought",
    ]);
  });

  test("a new message id ends the message, so a replay keeps two prompts apart", () => {
    const transcript = new Transcript();
    const chunk = (messageId: string, value: string) =>
      transcript.apply({
        sessionUpdate: "user_message_chunk",
        content: text(value),
        messageId,
      });
    chunk("a", "first ");
    chunk("a", "prompt");
    chunk("b", "second");
    expect(transcript.list()).toMatchObject([
      { role: "user", text: "first prompt" },
      { role: "user", text: "second" },
    ]);
  });

  test("a prompt the user sends is a message of its own, never merged into the last one", () => {
    const transcript = new Transcript();
    transcript.startMessage("user", "one");
    transcript.startMessage("user", "two");
    expect(transcript.list()).toMatchObject([{ text: "one" }, { text: "two" }]);
  });

  test("a permission offers only the options it listed", () => {
    const transcript = new Transcript();
    transcript.addPermission({
      id: "p:1",
      title: "Run",
      options: [{ id: "yes", name: "Allow", kind: "allow_once" }],
    });
    expect(transcript.offers("p:1", "yes")).toBe(true);
    expect(transcript.offers("p:1", "other")).toBe(false);
    expect(transcript.offers("p:none", "yes")).toBe(false);
  });

  test("a tool call update changes only the fields it carries", () => {
    const transcript = new Transcript();
    transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "1",
      title: "Edit a.ts",
      kind: "edit",
      content: [{ type: "diff", path: "/a.ts", oldText: "x", newText: "y" }],
      locations: [{ path: "/a.ts" }],
    });
    const updated = transcript.apply({
      sessionUpdate: "tool_call_update",
      toolCallId: "1",
      status: "completed",
    });
    expect(updated).toEqual({
      kind: "tool",
      id: "t:1",
      title: "Edit a.ts",
      toolKind: "edit",
      status: "completed",
      content: [{ type: "diff", path: "/a.ts", oldText: "x", newText: "y" }],
      paths: ["/a.ts"],
    });
  });

  test("an update for an unseen tool call creates it", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "tool_call_update",
      toolCallId: "9",
      status: "failed",
    });
    expect(entry).toMatchObject({ kind: "tool", id: "t:9", status: "failed" });
  });

  test("a plan replaces the earlier plan", () => {
    const transcript = new Transcript();
    const step = (status: "pending" | "completed") => ({
      content: "do it",
      status,
      priority: "high" as const,
    });
    transcript.apply({ sessionUpdate: "plan", entries: [step("pending")] });
    transcript.apply({ sessionUpdate: "plan", entries: [step("completed")] });
    expect(transcript.list()).toEqual([
      {
        kind: "plan",
        id: "plan",
        steps: [{ text: "do it", status: "completed", priority: "high" }],
      },
    ]);
  });

  test("pending permissions are listed until resolved", () => {
    const transcript = new Transcript();
    transcript.addPermission({ id: "p:1", title: "Run", options: [] });
    expect(transcript.pendingPermissions()).toEqual(["p:1"]);
    transcript.resolvePermission("p:1", "yes");
    expect(transcript.pendingPermissions()).toEqual([]);
  });

  test("an update that has no row returns nothing", () => {
    const transcript = new Transcript();
    expect(
      transcript.apply({ sessionUpdate: "current_mode_update", currentModeId: "x" }),
    ).toBeUndefined();
  });

  test("an image block joins the agent's message instead of becoming [image]", () => {
    const transcript = new Transcript();
    transcript.apply({ sessionUpdate: "agent_message_chunk", content: text("Here: ") });
    const entry = transcript.apply({
      sessionUpdate: "agent_message_chunk",
      content: { type: "image", mimeType: "image/png", data: "AAAA" },
    });
    expect(entry).toMatchObject({
      kind: "message",
      role: "agent",
      text: "Here: ",
      images: [{ mimeType: "image/png", data: "AAAA" }],
    });
    expect(transcript.list()).toHaveLength(1);
  });

  test("an image of a type the pane cannot show stays a marker", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "agent_message_chunk",
      content: { type: "image", mimeType: "image/tiff", data: "AAAA" },
    });
    expect(entry).toMatchObject({ kind: "message", text: "[image]" });
  });

  test("an image block in a tool result stays an image in the transcript", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "image-1",
      title: "Generate image",
      content: [
        { type: "content", content: { type: "image", mimeType: "image/png", data: "AAAA" } },
      ],
    });
    expect(entry).toMatchObject({
      kind: "tool",
      content: [{ type: "image", image: { mimeType: "image/png", data: "AAAA" } }],
    });
  });

  test("a link to an image file becomes markdown that shows it, in a message and a tool call", () => {
    const transcript = new Transcript();
    const link = { type: "resource_link" as const, uri: "file:///w/a%20b.png", name: "a b.png" };
    const message = transcript.apply({ sessionUpdate: "agent_message_chunk", content: link });
    expect(message).toMatchObject({ kind: "message", text: "\n\n![a b.png](</w/a b.png>)\n\n" });
    const tool = transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "1",
      title: "Screenshot",
      content: [{ type: "content", content: link }],
    });
    expect(tool).toMatchObject({
      kind: "tool",
      content: [{ type: "text", text: "\n\n![a b.png](</w/a b.png>)\n\n" }],
    });
  });

  test("a link to an image on a drive names the path with a drive and slashes", () => {
    const link = { type: "resource_link" as const, uri: "file:///C:/w/a%20b.png", name: "a b.png" };
    expect(
      new Transcript().apply({ sessionUpdate: "agent_message_chunk", content: link }),
    ).toMatchObject({
      text: "\n\n![a b.png](<C:/w/a b.png>)\n\n",
    });
  });

  test("a link to anything else stays a marker", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "agent_message_chunk",
      content: { type: "resource_link", uri: "file:///w/a.ts", name: "a.ts" },
    });
    expect(entry).toMatchObject({ text: "[resource_link]" });
  });

  test("a message between the chat and a subagent is a link entry; other messages stay out", () => {
    const transcript = new Transcript();
    const isChild = (id: string) => id === "c1";
    const sent = transcript.apply(
      {
        sessionUpdate: "session_message",
        messageId: "m1",
        senderSessionId: "s1",
        recipientSessionId: "c1",
        content: [text("Find callers")],
      },
      isChild,
    );
    expect(sent).toEqual({
      kind: "subagent",
      id: "m:m1",
      sessionId: "c1",
      direction: "sent",
      text: "Find callers",
    });

    // The reply streams before its patch names its sender: it shows once the sender is known.
    const early = transcript.apply(
      { sessionUpdate: "session_message_chunk", messageId: "m2", content: text("Three ") },
      isChild,
    );
    expect(early).toBeUndefined();
    const reply = transcript.apply(
      {
        sessionUpdate: "session_message",
        messageId: "m2",
        senderSessionId: "c1",
        recipientSessionId: "s1",
      },
      isChild,
    );
    expect(reply).toMatchObject({
      kind: "subagent",
      id: "m:m2",
      sessionId: "c1",
      direction: "received",
      text: "Three ",
    });

    const between = transcript.apply(
      {
        sessionUpdate: "session_message",
        messageId: "m3",
        senderSessionId: "s1",
        recipientSessionId: "other",
        content: [text("not a subagent")],
      },
      isChild,
    );
    expect(between).toBeUndefined();
  });
});

describe("card tool calls", () => {
  const code = 'root = Card("Done", [Text("ok")])';

  test("a call shows as a card from Claude's input, keeping it through updates", () => {
    const transcript = new Transcript();
    transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "u1",
      title: "pane-ade-ui: show_ui",
      status: "pending",
      rawInput: {},
    });
    transcript.apply({ sessionUpdate: "tool_call_update", toolCallId: "u1", rawInput: { code } });
    const done = transcript.apply({
      sessionUpdate: "tool_call_update",
      toolCallId: "u1",
      status: "completed",
    });
    expect(done).toEqual({ kind: "ui", id: "t:u1", code, status: "completed" });
    expect(transcript.isUiCall("u1", undefined)).toBe(true);
  });

  test("Codex's input carries the code under its arguments", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "u2",
      title: "pane-ade-ui: show_ui",
      status: "completed",
      rawInput: { server: "pane-ade-ui", tool: "show_ui", arguments: { code } },
    });
    expect(entry).toEqual({ kind: "ui", id: "t:u2", code, status: "completed" });
  });

  test("another tool stays a tool call", () => {
    const transcript = new Transcript();
    const entry = transcript.apply({
      sessionUpdate: "tool_call",
      toolCallId: "t1",
      title: "other: show_ui",
      rawInput: { code },
    });
    expect(entry).toMatchObject({ kind: "tool" });
    expect(transcript.isUiCall("t1", "other: show_ui")).toBe(false);
  });
});
