import { describe, expect, test } from "bun:test";
import { NAME_SEARCH_PROVIDER } from "./name-search.ts";

const signal = new AbortController().signal;
const ask = async (query: string, options?: Record<string, unknown>) =>
  (
    await NAME_SEARCH_PROVIDER.fetch?.({
      query,
      workspaceId: null,
      limit: 5,
      options,
      showHidden: false,
      signal,
    })
  )?.results ?? [];

describe("name search provider", () => {
  test("an empty box suggests the default and answers null", async () => {
    const results = await ask("  ", { default: "repo" });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ title: "repo", value: null });
  });

  test("typed text is the answer, trimmed", async () => {
    const results = await ask(" my work ", { default: "repo" });
    expect(results[0]).toMatchObject({ title: "my work", value: "my work" });
  });

  test("is only offered to a pick of its own kind", () => {
    expect(NAME_SEARCH_PROVIDER.mixed).toBe(false);
    expect(NAME_SEARCH_PROVIDER.kind).toBe("name");
  });
});
