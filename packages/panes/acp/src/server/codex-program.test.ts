import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CODEX_VERSION, downloadCodex } from "./codex-program.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-codex-"));
  dirs.push(dir);
  return dir;
};

describe("downloadCodex", () => {
  test("the pinned version is the one the codex-acp dependency runs", () => {
    const manifest = require.resolve("@openai/codex/package.json", {
      paths: [require.resolve("@agentclientprotocol/codex-acp")],
    });
    expect(JSON.parse(readFileSync(manifest, "utf8")).version).toBe(CODEX_VERSION);
  });

  test("a platform with no release says so and names the way out", async () => {
    await expect(downloadCodex({ dir: tmp(), platform: "freebsd", arch: "x64" })).rejects.toThrow(
      "codex download is not supported on freebsd-x64: put codex on the PATH",
    );
  });

  test("a download of the wrong file is refused and leaves nothing behind", async () => {
    const dir = tmp();
    const requested: string[] = [];
    await expect(
      downloadCodex({
        dir,
        platform: "linux",
        arch: "x64",
        fetch: async (url) => {
          requested.push(url);
          return new Response("not codex");
        },
      }),
    ).rejects.toThrow(/could not download codex .*not the pinned/);
    expect(requested).toEqual([
      `https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-x86_64-unknown-linux-musl.tar.gz`,
    ]);
    expect(await Bun.file(join(dir, CODEX_VERSION, "codex")).exists()).toBe(false);
  });

  test("a failed request names the url and the status", async () => {
    await expect(
      downloadCodex({
        dir: tmp(),
        platform: "linux",
        arch: "x64",
        fetch: async () => new Response("", { status: 404 }),
      }),
    ).rejects.toThrow("answered 404");
  });

  test("a copy whose files are not the pinned ones is downloaded afresh, not used", async () => {
    const dir = tmp();
    await Bun.write(join(dir, CODEX_VERSION, "codex"), "x");
    await Bun.write(join(dir, CODEX_VERSION, "codex-code-mode-host"), "x");
    let requests = 0;
    await expect(
      downloadCodex({
        dir,
        platform: "linux",
        arch: "x64",
        fetch: async () => {
          requests += 1;
          return new Response("not codex");
        },
      }),
    ).rejects.toThrow("not the pinned");
    expect(requests).toBe(1);
  });

  test("a download larger than the cap is refused", async () => {
    const big = new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(64 * 1024 * 1024));
        },
      }),
    );
    await expect(
      downloadCodex({ dir: tmp(), platform: "linux", arch: "x64", fetch: async () => big }),
    ).rejects.toThrow("is larger than");
  });

  test.skipIf(process.platform === "win32")("the state folders are private", async () => {
    const dir = join(tmp(), "state");
    await downloadCodex({
      dir,
      platform: "linux",
      arch: "x64",
      fetch: async () => new Response("not codex"),
    }).catch(() => undefined);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, CODEX_VERSION)).mode & 0o777).toBe(0o700);
  });

  test.skipIf(
    process.env.PANE_ADE_CODEX_DOWNLOAD !== "1" ||
      `${process.platform}-${process.arch}` !== "linux-x64",
  )(
    "the real release downloads with its code mode sidecar, checks and runs",
    async () => {
      const dir = tmp();
      const path = await downloadCodex({ dir });
      const reused = await downloadCodex({
        dir,
        fetch: async () => {
          throw new Error("a verified copy needs no request");
        },
      });
      expect(reused).toBe(path);
      expect(statSync(path).mode & 0o111).not.toBe(0);
      const run = Bun.spawnSync([path, "--version"]);
      expect(run.stdout.toString()).toContain(CODEX_VERSION);
      expect(statSync(join(dirname(path), "codex-code-mode-host")).mode & 0o111).not.toBe(0);
    },
    300_000,
  );
});
