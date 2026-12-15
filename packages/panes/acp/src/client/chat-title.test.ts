import { describe, expect, test } from "bun:test";
import { chatTitle } from "./chat-title.ts";

describe("chatTitle", () => {
  test("is the session's title once the agent names it", () => {
    expect(
      chatTitle({ state: "ready", resumed: false, agent: "claude", title: "Fix the tab title" }),
    ).toBe("Fix the tab title");
  });

  test("is the agent's name until the session has a title", () => {
    expect(chatTitle({ state: "ready", resumed: false, agent: "claude", title: "" })).toBe(
      "claude",
    );
  });

  test("is agent chat before the session starts", () => {
    expect(chatTitle(undefined)).toBe("agent chat");
  });
});
