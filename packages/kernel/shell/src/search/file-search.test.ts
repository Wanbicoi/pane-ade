/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import type { OpenRequest, SearchProvider, SearchRequest } from "@pane-ade/sdk/client";

let storeConfig: unknown = null;
let openPanes: { id: string }[] = [];
const opened: OpenRequest[] = [];
const queries: { path: string; input: unknown }[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  clientState: () => ({ config: storeConfig, panes: openPanes }),
  trpcQuery: async (path: string, input: unknown) => {
    queries.push({ path, input });
    if (path === "search.files") return { files: [{ path: "/w/a.ts", relative: "a.ts" }] };
    return {
      matches: [{ path: "/w/a.ts", relative: "a.ts", line: 3, col: 1, text: "needle" }],
      partial: true,
    };
  },
  workbench: {
    open: (request: OpenRequest) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: "e1" });
    },
  },
}));

const { FILE_SEARCH_PROVIDERS } = await import("./file-search.ts");

function provider(kind: string): SearchProvider {
  const found = FILE_SEARCH_PROVIDERS.find((candidate) => candidate.kind === kind);
  if (!found) throw new Error(`no ${kind} provider`);
  return found;
}

function request(extra: Partial<SearchRequest> = {}): SearchRequest {
  return {
    query: "a",
    workspaceId: "w1",
    limit: 50,
    options: undefined,
    showHidden: false,
    signal: new AbortController().signal,
    ...extra,
  };
}

describe("file provider", () => {
  test("is reachable by the @ prefix and takes part in the unprefixed search", () => {
    expect(provider("file").prefix).toBe("@");
    expect(provider("file").mixed).not.toBe(false);
  });

  test("a row hands back the path as its value", async () => {
    const answer = await provider("file").fetch?.(request());
    expect(answer?.results[0]?.value).toBe("/w/a.ts");
  });

  test("asks for the extensions a pick wants", async () => {
    queries.length = 0;
    await provider("file").fetch?.(request({ options: { extensions: [".md"] } }));
    expect(queries[0]).toEqual({
      path: "search.files",
      input: { workspaceId: "w1", q: "a", limit: 50, extensions: [".md"] },
    });
  });

  test("asks the server for hidden files when the switch is on", async () => {
    queries.length = 0;
    await provider("file").fetch?.(request({ showHidden: true }));
    await provider("text").fetch?.(request({ showHidden: true }));
    expect(queries.map((query) => query.input)).toEqual([
      { workspaceId: "w1", q: "a", limit: 50, showHidden: true },
      { workspaceId: "w1", q: "a", limit: 50, showHidden: true },
    ]);
  });

  test("has nothing to search without a workspace", async () => {
    expect((await provider("file").fetch?.(request({ workspaceId: null })))?.results).toEqual([]);
  });

  // `shown` lists the editor panes open now; the mock opens every file as pane `e1`.
  async function openFile(config: unknown, shown: string[]) {
    storeConfig = config;
    openPanes = shown.map((id) => ({ id }));
    opened.length = 0;
    const answer = await provider("file").fetch?.(request());
    await answer?.results[0]?.run();
    return opened[0];
  }

  const file: OpenRequest["target"] = { kind: "file", path: "/w/a.ts" };

  test("the first result opens as a root split, whatever the placement config says", async () => {
    expect(await openFile({ sections: { search: { openPlacement: "tab" } } }, [])).toEqual({
      target: file,
      placement: "split",
    });
  });

  test("a later result joins the editor the first one opened, as a tab by default", async () => {
    await openFile(null, []);
    expect(await openFile(null, ["e1"])).toEqual({
      target: file,
      placement: "tab",
      from: { paneId: "e1" },
      recordOpenedBy: false,
    });
  });

  test("a later result takes the placement from the search config section", async () => {
    await openFile(null, []);
    expect(await openFile({ sections: { search: { openPlacement: "split" } } }, ["e1"])).toEqual({
      target: file,
      placement: "split",
      from: { paneId: "e1" },
      recordOpenedBy: false,
    });
  });

  test("starts over with a root split when the editor it joined is closed", async () => {
    await openFile(null, []);
    expect(await openFile(null, [])).toEqual({ target: file, placement: "split" });
  });

  test("falls back to tab when the search section is missing or invalid", async () => {
    await openFile(null, []);
    expect(await openFile({ sections: { search: { openPlacement: "reuse" } } }, ["e1"])).toEqual({
      target: file,
      placement: "tab",
      from: { paneId: "e1" },
      recordOpenedBy: false,
    });
  });
});

describe("text provider", () => {
  test("is reachable by the # prefix and stays out of the unprefixed search", () => {
    expect(provider("text").prefix).toBe("#");
    expect(provider("text").mixed).toBe(false);
  });

  test("returns matches at their line, and says when the search stopped early", async () => {
    storeConfig = null;
    opened.length = 0;
    const answer = await provider("text").fetch?.(request());
    expect(answer?.partial).toBe(true);
    expect(answer?.results[0]).toMatchObject({
      subtitle: "a.ts:3",
      preview: { key: "/w/a.ts", line: 3 },
    });
    answer?.results[0]?.run();
    expect(opened[0]?.target).toEqual({ kind: "file", path: "/w/a.ts", line: 3, col: 1 });
  });
});
