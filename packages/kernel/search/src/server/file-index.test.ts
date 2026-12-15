import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { LOCAL_HOST_ID } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import { join } from "pathe";
import { DEFAULT_SEARCH_RULES } from "../shared/index.ts";
import { FileIndex } from "./file-index.ts";

const localHosts = async () => createLocalHost();

const dirs: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-search-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe("FileIndex media coverage", () => {
  test("indexes images and supported videos, skips unsupported media", async () => {
    const root = workspace();
    for (const name of ["a.png", "b.mp4", "c.webm", "d.pdf", "e.mov", "f.m4v", "g.ogv"]) {
      writeFileSync(join(root, name), "");
    }

    const hits = await new FileIndex(localHosts).search(LOCAL_HOST_ID, root, "", 50);
    const names = hits.map((hit) => hit.relative).sort();
    expect(names).toEqual(["a.png", "b.mp4", "c.webm"]);
  });

  test("filters by extension before applying the result limit", async () => {
    const root = workspace();
    for (const name of ["a.ts", "b.ts", "c.md", "d.PNG", "e.mp4"]) {
      writeFileSync(join(root, name), "");
    }

    const index = new FileIndex(localHosts);
    const images = await index.search(LOCAL_HOST_ID, root, "", 1, [".png"]);
    expect(images.map((hit) => hit.relative)).toEqual(["d.PNG"]);

    const markdown = await index.search(LOCAL_HOST_ID, root, "", 50, ["md"]);
    expect(markdown.map((hit) => hit.relative)).toEqual(["c.md"]);

    const both = await index.search(LOCAL_HOST_ID, root, "", 50, [".md", ".png"]);
    expect(both.map((hit) => hit.relative).sort()).toEqual(["c.md", "d.PNG"]);
  });
});

describe("FileIndex ripgrep", () => {
  test("does not honour .gitignore when listing files", async () => {
    const root = workspace();
    writeFileSync(join(root, ".gitignore"), "secret.ts\nlogs/\n");
    mkdirSync(join(root, "logs"));
    writeFileSync(join(root, "logs", "a.ts"), "");
    writeFileSync(join(root, "secret.ts"), "");
    writeFileSync(join(root, "keep.ts"), "");

    const hits = await new FileIndex(localHosts).search(LOCAL_HOST_ID, root, "", 50);
    expect(hits.map((hit) => hit.relative)).toEqual([
      ".gitignore",
      "keep.ts",
      "logs/a.ts",
      "secret.ts",
    ]);
  });

  test("finds text with line and column, smart-case, literal", async () => {
    const root = workspace();
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, "a.ts"), "const x = 1;\n  const Needle = a.b(c);\n");
    writeFileSync(join(root, "node_modules", "n.ts"), "Needle\n");

    const index = new FileIndex(localHosts);
    const result = await index.searchText(
      LOCAL_HOST_ID,
      root,
      "Needle",
      10,
      DEFAULT_SEARCH_RULES,
      [],
    );
    expect(result.partial).toBe(false);
    expect(result.matches).toEqual([
      {
        path: join(root, "a.ts"),
        relative: "a.ts",
        line: 2,
        col: 9,
        text: "const Needle = a.b(c);",
      },
    ]);
    expect(
      (await index.searchText(LOCAL_HOST_ID, root, "needle", 10, DEFAULT_SEARCH_RULES, [])).matches
        .length,
    ).toBe(1);
    // literal, not regex
    expect(
      (await index.searchText(LOCAL_HOST_ID, root, "a.b(c)", 10, DEFAULT_SEARCH_RULES, [])).matches
        .length,
    ).toBe(1);
    expect(
      await index.searchText(LOCAL_HOST_ID, root, "zzz", 10, DEFAULT_SEARCH_RULES, []),
    ).toEqual({
      matches: [],
      partial: false,
    });
  });

  test("skips .hg and .svn and stops on an aborted signal", async () => {
    const root = workspace();
    for (const dir of [".hg", ".svn"]) {
      mkdirSync(join(root, dir));
      writeFileSync(join(root, dir, "x.ts"), "Needle\n");
    }
    writeFileSync(join(root, "a.ts"), "Needle\n");

    const index = new FileIndex(localHosts);
    expect(
      (
        await index.searchText(LOCAL_HOST_ID, root, "Needle", 10, DEFAULT_SEARCH_RULES, [])
      ).matches.map((hit) => hit.relative),
    ).toEqual(["a.ts"]);
    expect(
      await index.searchText(
        LOCAL_HOST_ID,
        root,
        "Needle",
        10,
        DEFAULT_SEARCH_RULES,
        [],
        AbortSignal.abort(),
      ),
    ).toEqual({
      matches: [],
      partial: true,
    });
  });
});

describe("FileIndex cache", () => {
  function clock(start = 1_000) {
    let time = start;
    return {
      now: () => time,
      advance(ms: number) {
        time += ms;
      },
    };
  }

  test("reuses the index inside the TTL and rebuilds after it", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "");
    const time = clock();
    const index = new FileIndex(localHosts, time.now);

    expect((await index.search(LOCAL_HOST_ID, root, "", 50)).map((hit) => hit.relative)).toEqual([
      "a.ts",
    ]);
    writeFileSync(join(root, "b.ts"), "");
    expect((await index.search(LOCAL_HOST_ID, root, "", 50)).map((hit) => hit.relative)).toEqual([
      "a.ts",
    ]);

    time.advance(30_000);
    expect((await index.search(LOCAL_HOST_ID, root, "", 50)).map((hit) => hit.relative)).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  test("invalidate makes the next search rebuild at once", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "");
    const index = new FileIndex(localHosts, clock().now);

    await index.search(LOCAL_HOST_ID, root, "", 50);
    writeFileSync(join(root, "b.ts"), "");
    index.invalidate(LOCAL_HOST_ID, root);

    expect((await index.search(LOCAL_HOST_ID, root, "", 50)).map((hit) => hit.relative)).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  test("keeps only the most recent eight workspaces", async () => {
    const time = clock();
    const index = new FileIndex(localHosts, time.now);
    const roots = Array.from({ length: 9 }, () => workspace());
    for (const [position, root] of roots.entries()) {
      writeFileSync(join(root, `only-${position}.ts`), "");
      await index.search(LOCAL_HOST_ID, root, "", 50);
      time.advance(1);
    }

    // NOTE: The first workspace fell out of the cache, so a new file shows up.
    const first = roots[0] as string;
    writeFileSync(join(first, "added.ts"), "");
    expect((await index.search(LOCAL_HOST_ID, first, "", 50)).map((hit) => hit.relative)).toEqual([
      "added.ts",
      "only-0.ts",
    ]);
  });

  test("a workspace root that is not a directory is not indexed", async () => {
    const root = workspace();
    const file = join(root, "file.ts");
    writeFileSync(file, "");

    expect(await new FileIndex(localHosts).search(LOCAL_HOST_ID, file, "", 50)).toEqual([]);
  });

  test("limits a text search to the given files, and ignores paths outside the root", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    writeFileSync(join(root, "b.ts"), "Needle\n");

    const index = new FileIndex(localHosts);
    const search = async (paths: string[]) =>
      (
        await index.searchText(LOCAL_HOST_ID, root, "Needle", 10, DEFAULT_SEARCH_RULES, paths)
      ).matches.map((hit) => hit.relative);
    expect(await search([join(root, "b.ts")])).toEqual(["b.ts"]);
    expect(await search([join(root, "a.ts"), join(root, "b.ts")])).toHaveLength(2);
    expect(await search(["/etc/passwd"])).toEqual([]);
  });
});
