import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { seedClientState } from "../seed-store.ts";
import { ClientProvider, createTestRuntime } from "../test-support.ts";
import { Markdown } from "./Markdown.tsx";

afterEach(cleanup);

const TICKET = {
  pattern: "[A-Z]{2,}-\\d+",
  panes: ["markdown"],
  command: "test.open",
  args: { query: "$text" },
};

/** Render `content` with the ticket pattern configured; `ran` collects the commands a click runs. */
function setup(content: string, linkPane: string | undefined, panes = ["markdown"]) {
  const ran: Record<string, unknown>[] = [];
  const runtime = createTestRuntime([], {
    commands: { "test.open": (args) => ran.push(args ?? {}) },
  });
  seedClientState({
    config: {
      keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
      sections: { links: { activation: "click", patterns: [{ ...TICKET, panes }] } },
    },
  });
  render(
    <ClientProvider runtime={runtime}>
      <Markdown content={content} path={null} paneId="p1" workspaceId="w1" linkPane={linkPane} />
    </ClientProvider>,
  );
  return ran;
}

describe("Markdown linkPane", () => {
  test("a pattern that lists the pane turns plain text into a link that runs its command", () => {
    const ran = setup("Fixed PROJ-12 today.", "markdown");
    fireEvent.click(screen.getByRole("button", { name: "PROJ-12" }));
    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatchObject({ query: "PROJ-12", sourcePaneId: "p1", workspaceId: "w1" });
  });

  test("links text in a table header and a list item, which no element override is needed for", () => {
    setup("| See PROJ-1 |\n| --- |\n| x |\n\n- item PROJ-2\n", "markdown");
    expect(screen.getAllByRole("button", { name: /PROJ/ }).map((link) => link.textContent)).toEqual(
      ["PROJ-1", "PROJ-2"],
    );
  });

  test("links a path in inline code but not in a fence", () => {
    setup("`PROJ-3`\n\n```\nPROJ-4\n```\n", "markdown");
    expect(screen.getAllByRole("button", { name: /PROJ/ }).map((link) => link.textContent)).toEqual(
      ["PROJ-3"],
    );
  });

  test("shows no links without a linkPane", () => {
    setup("Fixed PROJ-12 today.", undefined);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("uses the patterns of the named pane type only", () => {
    setup("Fixed PROJ-12 today.", "markdown", ["acp"]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
