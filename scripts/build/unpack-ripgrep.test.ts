import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  type renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unpackRipgrep } from "./unpack-ripgrep.ts";

/** The name a copy of `text` has in the cache: its first 12 hex digits, and `.exe` on Windows. */
const rgName = (text: string) =>
  `rg-${sha(text).slice(0, 12)}${process.platform === "win32" ? ".exe" : ""}`;
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
let scratch: string;
let source: string;
let home: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "pane-ade-rg-"));
  home = join(scratch, "home");
  mkdirSync(home);
  source = join(scratch, "rg-source");
  writeFileSync(source, "a ripgrep");
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("unpacking the embedded ripgrep", () => {
  test("copies it once into the cache folder under a name that carries its hash, as an executable", () => {
    const out = unpackRipgrep(source, sha("a ripgrep"), { home });
    expect(out).toContain(join(".cache", "pane-ade", "bin", rgName("a ripgrep")));
    expect(readFileSync(out, "utf8")).toBe("a ripgrep");
    if (process.platform !== "win32") expect(statSync(out).mode & 0o111).not.toBe(0);
  });

  test("does not write again when the file there matches", () => {
    const out = unpackRipgrep(source, sha("a ripgrep"), { home });
    const old = new Date(2020, 0, 1);
    utimesSync(out, old, old);
    expect(unpackRipgrep(source, sha("a ripgrep"), { home })).toBe(out);
    expect(statSync(out).mtimeMs).toBe(old.getTime());
  });

  test("replaces a file that is not the one this build embeds, which the folder's owner could have put there", () => {
    const out = unpackRipgrep(source, sha("a ripgrep"), { home });
    writeFileSync(out, "something else");
    expect(unpackRipgrep(source, sha("a ripgrep"), { home })).toBe(out);
    expect(readFileSync(out, "utf8")).toBe("a ripgrep");
  });

  test("two versions are two files, so neither replaces the other", () => {
    writeFileSync(join(scratch, "rg-two"), "another ripgrep");
    const first = unpackRipgrep(source, sha("a ripgrep"), { home });
    const second = unpackRipgrep(join(scratch, "rg-two"), sha("another ripgrep"), { home });
    expect(first).not.toBe(second);
    expect(readFileSync(first, "utf8")).toBe("a ripgrep");
  });

  test("leaves no staging folder behind", () => {
    const out = unpackRipgrep(source, sha("a ripgrep"), { home });
    const dir = join(out, "..");
    expect(new Bun.Glob(".rg-*").scanSync({ cwd: dir, onlyFiles: false }).next().done).toBe(true);
  });

  test("a source that is not there fails and leaves no staging folder", () => {
    expect(() => unpackRipgrep(join(scratch, "missing"), sha("x"), { home })).toThrow();
    const dir = join(home, ".cache", "pane-ade", "bin");
    expect(readdirSync(dir)).toEqual([]);
  });

  test("a rename that fails because another start finished first is fine when its file matches", () => {
    let out = "";
    const raced: typeof renameSync = (from, to) => {
      out = String(to);
      writeFileSync(out, "a ripgrep");
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    };
    expect(unpackRipgrep(source, sha("a ripgrep"), { home, rename: raced })).toBe(out);
    expect(readFileSync(out, "utf8")).toBe("a ripgrep");
  });

  test("a rename that fails with no file there fails, and the staging folder goes with it", () => {
    const failing: typeof renameSync = () => {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    };
    expect(() => unpackRipgrep(source, sha("a ripgrep"), { home, rename: failing })).toThrow(
      "EACCES",
    );
    expect(readdirSync(join(home, ".cache", "pane-ade", "bin"))).toEqual([]);
  });

  test("an `rg` an earlier build left under its old name is removed, and nothing else", () => {
    const bin = join(home, ".cache", "pane-ade", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "rg"), "old");
    writeFileSync(join(bin, "rg-other"), "another version");
    unpackRipgrep(source, sha("a ripgrep"), { home });
    expect(readdirSync(bin).sort()).toEqual(["rg-other", rgName("a ripgrep")].sort());
  });

  describe.skipIf(process.platform === "win32")("the folders it runs the program from", () => {
    test("a bin folder that others can write to is made private", () => {
      const bin = join(home, ".cache", "pane-ade", "bin");
      mkdirSync(bin, { recursive: true });
      chmodSync(bin, 0o777);
      unpackRipgrep(source, sha("a ripgrep"), { home });
      expect(statSync(bin).mode & 0o777).toBe(0o700);
    });

    test("a cache folder others can write to loses that, and keeps the rest of its mode", () => {
      const cache = join(home, ".cache", "pane-ade");
      mkdirSync(cache, { recursive: true });
      chmodSync(cache, 0o777);
      unpackRipgrep(source, sha("a ripgrep"), { home });
      expect(statSync(cache).mode & 0o777).toBe(0o755);
    });

    test("a folder that belongs to another user is refused, so the program in it is not run", () => {
      const other = (process.getuid?.() ?? 0) + 1;
      expect(() => unpackRipgrep(source, sha("a ripgrep"), { home, uid: other })).toThrow(
        "belongs to another user",
      );
    });
  });

  test("two starts at once end with one matching file and no staging folder", async () => {
    const script = join(scratch, "start.ts");
    writeFileSync(
      script,
      `import { unpackRipgrep } from ${JSON.stringify(join(import.meta.dir, "unpack-ripgrep.ts"))};
console.log(unpackRipgrep(${JSON.stringify(source)}, ${JSON.stringify(sha("a ripgrep"))}, { home: ${JSON.stringify(home)} }));`,
    );
    const runs = await Promise.all(
      [1, 2, 3, 4].map(async () => {
        const child = Bun.spawn({
          cmd: [process.execPath, script],
          stdout: "pipe",
          stderr: "pipe",
        });
        const [out, err] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ]);
        return { code: await child.exited, out: out.trim(), err };
      }),
    );
    expect(runs.map((run) => run.code)).toEqual([0, 0, 0, 0]);
    expect(new Set(runs.map((run) => run.out)).size).toBe(1);
    const bin = join(home, ".cache", "pane-ade", "bin");
    expect(readdirSync(bin)).toEqual([rgName("a ripgrep")]);
    expect(readFileSync(runs[0]?.out ?? "", "utf8")).toBe("a ripgrep");
  });
});
