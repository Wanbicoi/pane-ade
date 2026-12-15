import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AcpEntry } from "../shared/index.ts";
import { ThoughtRow } from "./ThoughtRow.tsx";

let runtime: ReturnType<typeof createTestRuntime>;

beforeEach(() => {
  runtime = createTestRuntime([]);
  seedClientState({
    config: {
      keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
      sections: { links: { activation: "ctrl-click", patterns: [] } },
    },
  });
});

afterEach(cleanup);

const thought: Extract<AcpEntry, { kind: "message" }> = {
  kind: "message",
  id: "thought-1",
  role: "thought",
  text: "I should inspect the code first.",
};

function row(live: boolean) {
  return (
    <ClientProvider runtime={runtime}>
      <ThoughtRow entry={thought} live={live} />
    </ClientProvider>
  );
}

describe("an agent thought", () => {
  test("is a row like a tool call: collapsed, and it opens to the thought", async () => {
    const user = userEvent.setup();
    render(row(false));
    const button = screen.getByRole("button", { name: "Thinking" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(thought.text)).toBeNull();

    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(thought.text)).toBeDefined();
  });

  test("shows a spinner while the agent still thinks", () => {
    const view = render(row(true));
    expect(view.container.querySelector('[data-icon="loader-circle"]')).not.toBeNull();
    view.rerender(row(false));
    expect(view.container.querySelector('[data-icon="loader-circle"]')).toBeNull();
  });
});
