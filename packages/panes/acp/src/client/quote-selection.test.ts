import { afterEach, describe, expect, test } from "bun:test";
import type { Pane, PaneSelection } from "@pane-ade/sdk";
import type { SearchRequest } from "@pane-ade/sdk/client";
import { seedClientState } from "@pane-ade/ui";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { acpChatProvider, formatQuote, openingChat, quoteSelection } from "./quote-selection.ts";
import { EMPTY_DRAFT, useAcpState } from "./state.ts";

const NOW = 1_700_000_000_000;

function pane(id: string, type: string, openedBy?: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type,
    config: {},
    sort: 0,
    ...(openedBy === undefined ? {} : { openedBy }),
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const chat = pane("chat", "acp");
const review = pane("review", "review", "chat");
const diff = pane("diff", "diff", "review");
const loose = pane("loose", "editor");

const selection: PaneSelection = {
  text: "const answer = 42;\n\nreturn answer;",
  cite: "src/a.ts:3-5 (main...HEAD)",
  file: { path: "src/a.ts", startLine: 3, endLine: 5, root: "/srv/wt" },
};

afterEach(() => {
  useAcpState.setState({ drafts: {} });
});

describe("openingChat", () => {
  test("finds the chat a pane was opened by, through the panes between", () => {
    const panes = [chat, review, diff, loose];
    expect(openingChat("review", panes)?.id).toBe("chat");
    expect(openingChat("diff", panes)?.id).toBe("chat");
  });

  test("finds none for a pane no chat opened", () => {
    expect(openingChat("loose", [chat, loose])).toBeUndefined();
  });

  test("finds none when a pane in the chain is gone", () => {
    expect(openingChat("diff", [chat, diff])).toBeUndefined();
  });

  test("finds none for a chat, so a quote of a chat goes to another one", () => {
    expect(openingChat("child", [chat, pane("child", "acp", "chat")])).toBeUndefined();
  });
});

describe("formatQuote", () => {
  test("quotes the text under where it came from, then the note", () => {
    expect(formatQuote(selection, "  why not cancel here?  ")).toBe(
      [
        "> From src/a.ts:3-5 (main...HEAD)",
        "> (in /srv/wt)",
        ">",
        "> const answer = 42;",
        ">",
        "> return answer;",
        "",
        "why not cancel here?",
      ].join("\n"),
    );
  });

  test("a quote of another chat says how to read that chat whole", () => {
    const quoted = formatQuote(
      { text: "ran rg", cite: 'agent chat "a" (pane p9)', data: { chatPaneId: "p9" } },
      "",
    );
    expect(quoted).toContain(`pane-ade ctl call acp.snapshot '{"paneId":"p9"}'`);
    expect(quoted.endsWith("`")).toBe(true);
  });
});

function setup() {
  const trpc = fakeTrpc({});
  createTestRuntime([], { trpc: trpc.client });
  const panes = [chat, review];
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "w",
        host: "local",
        icon: "folder-open",
        path: "/w",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeWorkspaceId: "w1",
    panes,
    panesByWorkspace: { w1: panes },
  });
  return trpc;
}

describe("quoteSelection", () => {
  const note = (text: string, action: string) => ({ text, action });

  test("add puts the quote after what the chat's message box already holds", async () => {
    setup();
    useAcpState.getState().setDraft("chat", { ...EMPTY_DRAFT, text: "first thought" });
    await quoteSelection({ selection, sourcePaneId: "review", note: note("why?", "add") });
    expect(useAcpState.getState().drafts.chat?.text).toBe(
      `first thought\n\n${formatQuote(selection, "why?")}`,
    );
  });

  test("add sends nothing", async () => {
    const trpc = setup();
    await quoteSelection({ selection, sourcePaneId: "review", note: note("why?", "add") });
    expect(trpc.sent).toEqual([]);
  });

  test("send sends the message box with the quote to the chat", async () => {
    const trpc = setup();
    useAcpState.getState().setDraft("chat", { ...EMPTY_DRAFT, text: "first thought" });
    await quoteSelection({ selection, sourcePaneId: "review", note: note("", "send") });
    expect(trpc.sent).toEqual([
      {
        path: "acp.prompt",
        input: {
          paneId: "chat",
          text: `first thought\n\n${formatQuote(selection, "")}`,
          mentions: [],
          images: [],
        },
      },
    ]);
  });

  test("send starts the chat's session before the prompt goes", async () => {
    const trpc = setup();
    await quoteSelection({ selection, sourcePaneId: "review", note: note("", "send") });
    expect(trpc.mutations).toEqual([
      { path: "acp.open", input: { workspaceId: "w1", paneId: "chat" } },
    ]);
    expect(trpc.sent.map((call) => call.path)).toEqual(["acp.prompt"]);
  });

  test("send empties the chat's message box", async () => {
    setup();
    useAcpState.getState().setDraft("chat", { ...EMPTY_DRAFT, text: "first thought" });
    await quoteSelection({ selection, sourcePaneId: "review", note: note("", "send") });
    expect(useAcpState.getState().drafts.chat).toBeUndefined();
  });
});

describe("acpChatProvider", () => {
  async function resultsFor(query: string) {
    const fetch = acpChatProvider.fetch;
    if (!fetch) throw new Error("the chat provider has no fetch");
    const request: SearchRequest = {
      query,
      workspaceId: null,
      limit: 50,
      options: { exclude: "review" },
      showHidden: false,
      signal: new AbortController().signal,
    };
    const { results } = await fetch(request);
    return results;
  }

  test("lists a new chat first, ahead of the open chats", async () => {
    setup();
    const results = await resultsFor("");
    expect(results[0]?.value).toBe("new");
    expect(results[0]?.title).toBe("New agent chat");
  });

  test("a query that names no new chat leaves it out", async () => {
    setup();
    const results = await resultsFor("zzqx");
    expect(results.some((result) => result.value === "new")).toBe(false);
  });
});
