import { describe, expect, test } from "bun:test";
import { openedChats, type Pane } from "./chats.ts";

const pane = (id: string, type: string, openedBy?: string): Pane => ({
  id,
  type,
  surfaceId: "ws",
  ...(openedBy === undefined ? {} : { openedBy }),
});

describe("openedChats", () => {
  test("counts only agent chats the orchestrator opened", () => {
    const panes = [
      pane("orch", "acp"),
      pane("chat1", "acp", "orch"),
      pane("term", "terminal", "orch"),
      pane("chat2", "acp", "orch"),
      pane("userChat", "acp"),
    ];
    expect(openedChats("orch", panes)).toEqual(["chat1", "chat2"]);
  });

  test("ignores a chat opened from another chat", () => {
    const panes = [
      pane("orch", "acp"),
      pane("chat1", "acp", "orch"),
      pane("nested", "acp", "chat1"),
    ];
    expect(openedChats("orch", panes)).toEqual(["chat1"]);
  });

  test("is empty when the orchestrator opened no chat", () => {
    expect(openedChats("orch", [pane("orch", "acp"), pane("editor", "editor", "orch")])).toEqual(
      [],
    );
  });
});
