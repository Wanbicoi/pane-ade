import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_HOST_ID } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import { DEFAULT_SEARCH_RULES, type SearchRules } from "../shared/index.ts";
import { FileIndex } from "./file-index.ts";

// NOTE: The host's home is a folder of the test's own, so the ignore files it writes stay out of the real one.
const home = mkdtempSync(join(tmpdir(), "pane-ade-search-home-"));
const localHosts = async () => ({ ...createLocalHost(), home });

const dirs: string[] = [];

afterAll(() => rmSync(home, { recursive: true, force: true }));

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function tree(): string {
  const root = mkdtempSync(join(tmpdir(), "pane-ade-ignore-rules-"));
  dirs.push(root);
  mkdirSync(join(root, "gen"));
  mkdirSync(join(root, "dist"));
  writeFileSync(join(root, ".gitignore"), "secret.txt\n");
  writeFileSync(join(root, "secret.txt"), "");
  writeFileSync(join(root, "gen", "out.ts"), "");
  writeFileSync(join(root, "dist", "bundle.js"), "");
  writeFileSync(join(root, "keep.ts"), "");
  return root;
}

const rules = (over: Partial<SearchRules>): SearchRules => ({ ...DEFAULT_SEARCH_RULES, ...over });

async function names(root: string, over: Partial<SearchRules>): Promise<string[]> {
  const hits = await new FileIndex(localHosts).search(
    LOCAL_HOST_ID,
    root,
    "",
    50,
    undefined,
    rules(over),
  );
  return hits.map((hit) => hit.relative);
}

describe("search ignore rules", () => {
  test("the configured patterns decide what is skipped", async () => {
    expect(await names(tree(), { ignore: ["gen/"] })).toEqual([
      ".gitignore",
      "dist/bundle.js",
      "keep.ts",
      "secret.txt",
    ]);
  });

  test("a leading ! brings a skipped folder back", async () => {
    expect(await names(tree(), { ignore: ["dist/", "!dist/"] })).toContain("dist/bundle.js");
  });

  test("never reads .gitignore", async () => {
    expect(await names(tree(), {})).toContain("secret.txt");
  });

  test("hidden patterns skip paths until showHidden is set", async () => {
    const root = tree();
    writeFileSync(join(root, ".env"), "");
    mkdirSync(join(root, ".github"));
    writeFileSync(join(root, ".github", "ci.yml"), "");
    const hidden = [".*", "!.github"];
    const skipped = await names(root, { hidden });
    expect(skipped).not.toContain(".env");
    expect(skipped).toContain(".github/ci.yml");
    expect(await names(root, { hidden, showHidden: true })).toContain(".env");
  });

  test("ignore wins over hidden and stays on when showHidden is set", async () => {
    const root = tree();
    writeFileSync(join(root, ".env"), "");
    writeFileSync(join(root, ".keep"), "");
    const over = { hidden: [".*"], ignore: ["!.keep", ".env"] };
    const skipped = await names(root, over);
    expect(skipped).toContain(".keep");
    expect(skipped).not.toContain(".env");
    expect(await names(root, { ...over, showHidden: true })).not.toContain(".env");
  });

  test("a rule change is not served from the cache", async () => {
    const root = tree();
    const index = new FileIndex(localHosts);
    await index.search(LOCAL_HOST_ID, root, "", 50, undefined, rules({ ignore: [] }));
    const hits = await index.search(
      LOCAL_HOST_ID,
      root,
      "",
      50,
      undefined,
      rules({ ignore: ["gen/"] }),
    );
    expect(hits.map((hit) => hit.relative)).not.toContain("gen/out.ts");
  });

  test("never lists .git", async () => {
    const root = tree();
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".git", "config"), "");
    expect(await names(root, { ignore: [], showHidden: true })).not.toContain(".git/config");
  });
});
