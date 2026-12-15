/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import { additionPatch, createPatchReader } from "./patch.ts";

const roots: string[] = [];
const host = createLocalHost();

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pane-ade-patch-"));
  roots.push(root);
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  return root;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

function commit(root: string, message = "init"): void {
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-qm",
    message,
  ]);
}

type Options = Parameters<ReturnType<typeof createPatchReader>>[0]["options"];

function patchOf(root: string, path: string, options: Options = {}) {
  return createPatchReader()({
    hostId: "local",
    host,
    workspaceRoot: root,
    absolutePath: join(root, path),
    options,
  });
}

describe("additionPatch", () => {
  test("writes every line as added and counts them in the hunk header", () => {
    expect(additionPatch("a.txt", "one\ntwo\n")).toEqual({
      status: "ok",
      patch:
        "diff --git a/a.txt b/a.txt\nnew file mode 100644\n--- /dev/null\n+++ b/a.txt\n@@ -0,0 +1,2 @@\n+one\n+two\n",
    });
  });

  test("marks a last line that has no newline", () => {
    expect(additionPatch("a.txt", "one").patch).toContain("+one\n\\ No newline at end of file\n");
  });

  test("an empty file has a header and no hunk", () => {
    expect(additionPatch("a.txt", "").patch).not.toContain("@@");
  });
});

describe("a file's patch", () => {
  test("holds the changed hunk with a few lines of context", async () => {
    const root = await makeRepo();
    const lines = Array.from({ length: 40 }, (_, at) => `line ${at}`);
    await write(root, "a.txt", `${lines.join("\n")}\n`);
    commit(root);
    await write(
      root,
      "a.txt",
      `${lines.map((line) => (line === "line 20" ? "changed" : line)).join("\n")}\n`,
    );

    const result = await patchOf(root, "a.txt");

    expect(result.status).toBe("ok");
    expect(result.patch).toContain("-line 20\n+changed\n");
    expect(result.patch).toContain(" line 17\n");
    expect(result.patch).not.toContain("line 5\n");
  });

  test("is empty for a file that did not change", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\n");
    commit(root);

    expect(await patchOf(root, "a.txt")).toEqual({ status: "ok", patch: "" });
  });

  test("reads a deleted file as all removed", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\ntwo\n");
    commit(root);
    await unlink(join(root, "a.txt"));

    const result = await patchOf(root, "a.txt");

    expect(result.patch).toContain("deleted file mode");
    expect(result.patch).toContain("-one\n-two\n");
  });

  test("reads an untracked file as all added", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\n");
    commit(root);
    await write(root, "loose.txt", "new\nfile\n");

    const result = await patchOf(root, "loose.txt");

    expect(result.patch).toContain("new file mode 100644");
    expect(result.patch).toContain("@@ -0,0 +1,2 @@\n+new\n+file\n");
  });

  test("reads a file as added when the repository has no commit yet", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\n");

    expect((await patchOf(root, "a.txt")).patch).toContain("+one\n");
  });

  test("can ignore a change that is only whitespace", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\ntwo\n");
    commit(root);
    await write(root, "a.txt", "one\n  two\n");

    expect((await patchOf(root, "a.txt")).patch).toContain("+  two");
    expect(await patchOf(root, "a.txt", { ignoreWhitespace: true })).toEqual({
      status: "ok",
      patch: "",
    });
  });

  test("refuses a binary file", async () => {
    const root = await makeRepo();
    await write(root, "a.bin", "a\0b");
    commit(root);
    await write(root, "a.bin", "c\0d\0");
    await write(root, "new.bin", "x\0y");

    expect(await patchOf(root, "a.bin")).toEqual({ status: "binary", patch: "" });
    expect(await patchOf(root, "new.bin")).toEqual({ status: "binary", patch: "" });
  });

  test("refuses a patch over the size a diff may weigh", async () => {
    const root = await makeRepo();
    await write(root, "big.txt", "a".repeat(100).concat("\n").repeat(15_000));
    commit(root);
    await write(root, "big.txt", "b".repeat(100).concat("\n").repeat(15_000));

    expect(await patchOf(root, "big.txt")).toEqual({ status: "too-large", patch: "" });
  });

  test("refuses a patch git printed more of than a command may", async () => {
    const root = await makeRepo();
    await write(root, "big.txt", "a".repeat(100).concat("\n").repeat(30_000));
    commit(root);
    await write(root, "big.txt", "b".repeat(100).concat("\n").repeat(30_000));

    expect(await patchOf(root, "big.txt")).toEqual({ status: "too-large", patch: "" });
  });

  test("refuses a path outside the workspace root", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\n");
    commit(root);

    await expect(patchOf(root, "../elsewhere.txt")).rejects.toThrow("path escapes the workspace");
  });

  test("fails outside a repository", async () => {
    const root = await mkdtemp(join(tmpdir(), "pane-ade-patch-"));
    roots.push(root);
    await write(root, "a.txt", "one\n");

    await expect(patchOf(root, "a.txt")).rejects.toThrow("workspace is not a git repository");
  });
});

describe("a file's patch in a revision range", () => {
  async function makePaneRepo(): Promise<string> {
    const root = await makeRepo();
    await write(root, "keep.txt", "one\n");
    commit(root, "base");
    execFileSync("git", ["-C", root, "checkout", "-qb", "pane"]);
    await write(root, "keep.txt", "two\n");
    await write(root, "added.txt", "new\n");
    commit(root, "pane");
    return root;
  }

  test("compares the range's two commits, whatever the working tree holds", async () => {
    const root = await makePaneRepo();
    await write(root, "keep.txt", "dirty\n");

    const result = await patchOf(root, "keep.txt", { range: "main..pane" });

    expect(result.patch).toContain("-one\n+two\n");
    expect(result.patch).not.toContain("dirty");
  });

  test("a bare revision compares with the working tree, untracked files included", async () => {
    const root = await makePaneRepo();
    await write(root, "keep.txt", "three\n");
    await write(root, "loose.txt", "x\n");

    expect((await patchOf(root, "keep.txt", { range: "main" })).patch).toContain("+three");
    expect((await patchOf(root, "loose.txt", { range: "main" })).patch).toContain("+x");
  });

  test("reuses the commits it resolved until it is asked to read them again", async () => {
    const root = await makePaneRepo();
    const read = createPatchReader();
    const patch = (fresh: boolean) =>
      read({
        hostId: "local",
        host,
        workspaceRoot: root,
        absolutePath: join(root, "keep.txt"),
        options: { range: "main..pane", fresh },
      });
    expect((await patch(false)).patch).toContain("+two");

    await write(root, "keep.txt", "three\n");
    commit(root, "pane moves on");

    expect((await patch(false)).patch).toContain("+two");
    expect((await patch(true)).patch).toContain("+three");
  });

  test("refuses a revision that is not a commit", async () => {
    const root = await makePaneRepo();

    await expect(patchOf(root, "keep.txt", { range: "nope..pane" })).rejects.toThrow(
      "unknown revision: nope",
    );
  });
});
