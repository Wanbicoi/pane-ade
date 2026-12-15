/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import type { SearchRequest } from "@pane-ade/sdk/client";

const queries: { path: string; input: unknown }[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  namedHost: (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined),
  hostParam: (host: string | undefined) => (host === undefined ? {} : { host }),
  trpcSend: () => undefined,
  trpcQuery: async (path: string, input: unknown) => {
    queries.push({ path, input });
    return path === "workspace.recent" ? ["/home/troy/old"] : ["/home/troy/a"];
  },
}));

const { FOLDER_SEARCH_PROVIDER } = await import("./folder-search.ts");

async function ask(query: string, options?: Record<string, unknown>) {
  const request: SearchRequest = {
    query,
    workspaceId: null,
    limit: 50,
    options,
    showHidden: false,
    signal: new AbortController().signal,
  };
  queries.length = 0;
  return (await FOLDER_SEARCH_PROVIDER.fetch?.(request))?.results ?? [];
}

describe("folder search", () => {
  test("an empty query lists the host's removed workspaces, marked recent, for any host", async () => {
    const results = await ask("", { host: "troy" });
    expect(queries).toEqual([{ path: "workspace.recent", input: { host: "troy" } }]);
    expect(results.map((result) => [result.value, result.badge])).toEqual([
      ["/home/troy/old", "recent"],
    ]);
  });

  test("without a named host the server's default decides", async () => {
    await ask("");
    expect(queries).toEqual([{ path: "workspace.recent", input: {} }]);
  });

  test("a typed path is completed on the named host", async () => {
    await ask("/home/troy/", { host: "troy" });
    expect(queries).toEqual([
      { path: "workspace.listDirs", input: { path: "/home/troy/", host: "troy" } },
    ]);
  });
});
