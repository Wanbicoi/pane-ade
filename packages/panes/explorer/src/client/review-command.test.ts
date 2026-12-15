import { beforeEach, describe, expect, mock, test } from "bun:test";

const opened: unknown[] = [];
const asked: unknown[] = [];
let answer: { value: unknown } | null = null;
const moves: { path: string; input: unknown }[] = [];
const reported: unknown[] = [];
let failMove = false;
let activeWorkspaceId: string | null = "w1";
let focusedPaneId: string | null = "p_chat";
let explorerResult: { ok: true; paneId: string | null } | { ok: false; message: string } = {
  ok: true,
  paneId: "p_explorer",
};

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  clientState: () => ({ activeWorkspaceId, focusedPaneId }),
  shellWorkspaceId: (state: { activeWorkspaceId: string | null }) => state.activeWorkspaceId,
  trpcMutate: async (path: string, input: unknown) => {
    if (failMove) throw new Error("no layout");
    moves.push({ path, input });
    return true;
  },
  reportError: (error: unknown) => reported.push(error),
  workbench: {
    pick: async (request: unknown) => {
      asked.push(request);
      return answer;
    },
    open: async (request: unknown) => {
      opened.push(request);
      return opened.length === 1 ? explorerResult : { ok: true, paneId: "p_review" };
    },
  },
}));

const { reviewChanges } = await import("./review-command.ts");

beforeEach(() => {
  opened.length = 0;
  asked.length = 0;
  moves.length = 0;
  reported.length = 0;
  failMove = false;
  answer = null;
  activeWorkspaceId = "w1";
  focusedPaneId = "p_chat";
  explorerResult = { ok: true, paneId: "p_explorer" };
});

describe("the review command", () => {
  test("opens an explorer on the typed range as a tab of the focused pane's stack", async () => {
    answer = { value: "  main...HEAD " };

    await reviewChanges();

    expect(opened[0]).toEqual({
      target: { kind: "pane", type: "explorer", config: { range: "main...HEAD" } },
      placement: "tab",
      duplicate: true,
      from: { paneId: "p_chat" },
    });
  });

  test("with nothing focused the explorer opens without an anchor", async () => {
    answer = { value: "HEAD" };
    focusedPaneId = null;

    await reviewChanges();

    expect(opened[0]).not.toHaveProperty("from");
  });

  test("opens the review column of that range after the explorer, without taking focus", async () => {
    answer = { value: "main...HEAD" };

    await reviewChanges();

    expect(opened[1]).toEqual({
      target: {
        kind: "pane",
        type: "review",
        config: { workspaceId: "w1", range: "main...HEAD" },
      },
      placement: "tab",
      duplicate: true,
      focus: false,
      from: { paneId: "p_explorer" },
    });
  });

  test("nests the column beside the explorer and names the layout tab for the range", async () => {
    answer = { value: "main...HEAD" };

    await reviewChanges();

    expect(moves).toEqual([
      {
        path: "pane.move",
        input: { paneId: "p_review", targetId: "p_explorer", zone: "nest" },
      },
      {
        path: "pane.renameLayoutTab",
        input: { paneId: "p_explorer", title: "Review: main...HEAD" },
      },
    ]);
  });

  test("a nest that fails is reported and leaves the two tabs", async () => {
    answer = { value: "HEAD" };
    failMove = true;

    await reviewChanges();

    expect(reported).toHaveLength(1);
  });

  test("the prompt suggests HEAD", async () => {
    answer = { value: null };

    await reviewChanges();

    expect(asked[0]).toMatchObject({ kind: "name", options: { default: "HEAD" } });
  });

  test("keeping the suggestion reviews HEAD", async () => {
    answer = { value: null };

    await reviewChanges();

    expect(opened[0]).toMatchObject({ target: { config: { range: "HEAD" } } });
  });

  test("giving up opens nothing", async () => {
    await reviewChanges();

    expect(opened).toEqual([]);
  });

  test("with no active workspace it does not even ask", async () => {
    activeWorkspaceId = null;

    await reviewChanges();

    expect(asked).toEqual([]);
  });

  test("if the explorer cannot open, the review column is not opened either", async () => {
    answer = { value: "HEAD" };
    explorerResult = { ok: false, message: "no pane" };

    await reviewChanges();

    expect(opened).toHaveLength(1);
  });
});
