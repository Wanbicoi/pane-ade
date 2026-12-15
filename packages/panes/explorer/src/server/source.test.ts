/// <reference types="bun" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import { listDirectory } from "./source.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pane-ade-explorer-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function write(relativePath: string, content = ""): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

function names(entries: { name: string }[]): string[] {
  return entries.map((entry) => entry.name);
}

/** NOTE: The guard resolves the directory in the product; these tests exercise the listing. */
function list(
  relativePath: string,
  options: { showHidden: boolean; ignore: readonly string[]; hidden?: readonly string[] },
) {
  return listDirectory(createLocalHost().fs, resolve(root, relativePath), relativePath, {
    hidden: [".*"],
    ...options,
  });
}

describe("listDirectory", () => {
  test("sorts directories first, then names case-insensitively", async () => {
    await write("zeta.txt");
    await write("Alpha.txt");
    await write("src/index.ts");
    const listing = await list("", { showHidden: false, ignore: [] });
    expect(names(listing.entries)).toEqual(["src", "Alpha.txt", "zeta.txt"]);
    expect(listing.entries.map((entry) => entry.kind)).toEqual(["dir", "file", "file"]);
    expect(listing.relative).toBe("");
  });

  test("hides dot entries unless showHidden is set", async () => {
    await write(".env");
    await write("visible.txt");
    const hidden = await list("", { showHidden: false, ignore: [] });
    expect(names(hidden.entries)).toEqual(["visible.txt"]);
    const shown = await list("", { showHidden: true, ignore: [] });
    expect(names(shown.entries)).toEqual([".env", "visible.txt"]);
  });

  test("takes what counts as hidden from the hidden patterns", async () => {
    await write(".github/ci.yml");
    await write(".env");
    await write("visible.txt");
    const some = await list("", { showHidden: false, ignore: [], hidden: [".*", "!.github"] });
    expect(names(some.entries)).toEqual([".github", "visible.txt"]);
    const none = await list("", { showHidden: false, ignore: [], hidden: [] });
    expect(names(none.entries)).toEqual([".github", ".env", "visible.txt"]);
  });

  test("never reads .gitignore, whether hidden files are shown or not", async () => {
    await write(".gitignore", "dist/\n*.log\n");
    await write("dist/out.js");
    await write("app.log");
    await write("src/.gitignore", "*.tmp\n");
    await write("src/drop.tmp");

    for (const showHidden of [false, true]) {
      const top = await list("", { showHidden, ignore: [] });
      expect(names(top.entries)).toEqual(
        showHidden ? ["dist", "src", ".gitignore", "app.log"] : ["dist", "src", "app.log"],
      );
      const nested = await list("src", { showHidden, ignore: [] });
      expect(names(nested.entries)).toEqual(showHidden ? [".gitignore", "drop.tmp"] : ["drop.tmp"]);
    }
  });

  test("applies the ignore patterns while hidden files are shown", async () => {
    await write("dist/out.js");
    await write("src/a.snap");
    await write("src/b.ts");
    const top = await list("", { showHidden: true, ignore: ["dist/"] });
    expect(names(top.entries)).toEqual(["src"]);
    const src = await list("src", { showHidden: true, ignore: ["*.snap"] });
    expect(names(src.entries)).toEqual(["b.ts"]);
  });

  test("ignore wins over hidden and lets ! re-include what hidden hid", async () => {
    await write(".env");
    await write(".github/ci.yml");
    await write("src/a.gen.ts");
    await write("src/b.ts");

    const top = await list("", { showHidden: false, ignore: ["!.env"] });
    expect(names(top.entries)).toEqual(["src", ".env"]);
    const shown = await list("", { showHidden: true, ignore: [".env"] });
    expect(names(shown.entries)).toEqual([".github", "src"]);
    const src = await list("src", { showHidden: false, ignore: ["*.gen.ts"] });
    expect(names(src.entries)).toEqual(["b.ts"]);
  });

  test("trailing slash hides a whole subtree", async () => {
    await write("dist/out.js");
    await write("dist/nested/deep.js");
    await write("src/index.ts");
    const top = await list("", { showHidden: false, ignore: ["dist/"] });
    expect(names(top.entries)).toEqual(["src"]);
    const src = await list("src", { showHidden: false, ignore: ["dist/"] });
    expect(names(src.entries)).toEqual(["index.ts"]);
    const dist = await list("dist", { showHidden: false, ignore: [] });
    expect(names(dist.entries)).toEqual(["nested", "out.js"]);
  });

  test.skipIf(process.platform === "win32")(
    "marks file and directory symlinks without descending into them",
    async () => {
      await write("real.txt");
      await write("real-dir/inside.txt");
      await symlink(join(root, "real.txt"), join(root, "link.txt"));
      await symlink(join(root, "real-dir"), join(root, "link-dir"));
      const listing = await list("", { showHidden: false, ignore: [] });
      const entries = new Map(listing.entries.map((entry) => [entry.name, entry]));
      expect(entries.get("link.txt")?.kind).toBe("symlink-file");
      expect(entries.get("link.txt")?.target).toBe(await realpath(join(root, "real.txt")));
      expect(entries.get("link-dir")?.kind).toBe("symlink-dir");
      expect(entries.get("link-dir")?.target).toBe(await realpath(join(root, "real-dir")));
      expect(entries.get("real-dir")?.kind).toBe("dir");
      expect(entries.get("real-dir")?.target).toBeUndefined();
    },
  );

  test.skipIf(process.platform === "win32")(
    "reports a symlink whose target is missing as broken",
    async () => {
      await symlink(join(root, "gone"), join(root, "broken"));
      const listing = await list("", { showHidden: false, ignore: [] });
      const broken = listing.entries.find((entry) => entry.name === "broken");
      expect(broken?.kind).toBe("symlink-broken");
      expect(broken?.target).toBeNull();
    },
  );

  test("reports a missing directory", async () => {
    await expect(list("missing", { showHidden: false, ignore: [] })).rejects.toThrow(
      "directory is missing",
    );
  });

  test("caps oversized directories and reports truncation", async () => {
    await Promise.all(
      Array.from({ length: 1005 }, (_, index) =>
        write(`file-${String(index).padStart(4, "0")}.txt`),
      ),
    );
    const listing = await list("", { showHidden: false, ignore: [] });
    expect(listing.entries).toHaveLength(1000);
    expect(listing.truncated).toBe(true);
  });
});
