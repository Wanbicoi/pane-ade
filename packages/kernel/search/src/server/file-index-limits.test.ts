import { afterEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { LOCAL_HOST_ID } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import { join } from "pathe";

const localHosts = async () => createLocalHost();
const listed: { root: string; limit: number }[] = [];
let entries: string[] = [];

mock.module("./ripgrep.ts", () => ({
  listFiles: async (_host: unknown, root: string, limit: number) => {
    listed.push({ root, limit });
    return entries;
  },
  searchText: async () => ({ matches: [], partial: false }),
}));

const { FileIndex } = await import("./file-index.ts");

const dirs: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-search-limits-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
  listed.length = 0;
  entries = [];
});

describe("FileIndex limits", () => {
  test("asks ripgrep for at most the 50000 file cap", async () => {
    entries = ["a.ts"];
    const root = workspace();

    await new FileIndex(localHosts).search(LOCAL_HOST_ID, root, "", 50);

    expect(listed).toEqual([{ root, limit: 50_000 }]);
  });

  test("clamps the returned hits to the requested limit", async () => {
    entries = ["a.ts", "b.ts", "c.ts"];

    const hits = await new FileIndex(localHosts).search(LOCAL_HOST_ID, workspace(), "", 2);

    expect(hits.map((hit) => hit.relative)).toEqual(["a.ts", "b.ts"]);
  });

  test("an empty index has no hits and is not rebuilt inside the TTL", async () => {
    entries = [];
    const root = workspace();
    const index = new FileIndex(localHosts, () => 1_000);

    expect(await index.search(LOCAL_HOST_ID, root, "", 50)).toEqual([]);
    expect(await index.search(LOCAL_HOST_ID, root, "", 50)).toEqual([]);

    expect(listed).toHaveLength(1);
  });
});
