import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchHelperBuild } from "./helper-download.ts";

const ID = "0123456789abcdef";
const HELPER = "helper bytes";

function sha256(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex");
}

function release(files: Record<string, string>, seen: string[] = []) {
  return async (url: string): Promise<Response> => {
    const name = url.split("/").at(-1) ?? "";
    seen.push(name);
    const body = files[name];
    return body === undefined ? new Response("no", { status: 404 }) : new Response(body);
  };
}

function files(helper = HELPER): Record<string, string> {
  return {
    "helper-id": `${ID}\n`,
    "pane-ade-host-linux-x64": helper,
    "HELPER-SHA256SUMS": `${sha256(`${ID}\n`)}  helper-id\n${sha256(HELPER)}  pane-ade-host-linux-x64\n`,
  };
}

describe("fetchHelperBuild", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "helper-download-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const base = () => ({ dir, baseUrl: "https://x/v1", version: "1" });

  test("reads the build id without downloading a helper", async () => {
    const seen: string[] = [];
    const build = await fetchHelperBuild({ ...base(), fetch: release(files(), seen) });
    expect(build?.id).toBe(ID);
    expect(seen).not.toContain("pane-ade-host-linux-x64");
  });

  test("downloads a platform's helper checked against the sums", async () => {
    const build = await fetchHelperBuild({ ...base(), fetch: release(files()) });
    const file = await build?.artifactFor("linux-x64");
    expect(file && (await readFile(file, "utf8"))).toBe(HELPER);
  });

  test.skipIf(process.platform === "win32")("the downloaded helper is executable", async () => {
    const build = await fetchHelperBuild({ ...base(), fetch: release(files()) });
    const file = await build?.artifactFor("linux-x64");
    expect(file && (await stat(file)).mode & 0o111).not.toBe(0);
  });

  test("does not download a helper again while the cached one matches", async () => {
    const seen: string[] = [];
    const build = await fetchHelperBuild({ ...base(), fetch: release(files(), seen) });
    await build?.artifactFor("linux-x64");
    seen.length = 0;
    await build?.artifactFor("linux-x64");
    expect(seen).toEqual([]);
  });

  test("a platform with no row has no helper", async () => {
    const build = await fetchHelperBuild({ dir, baseUrl: "https://x/v1", fetch: release(files()) });
    expect(await build?.artifactFor("darwin-arm64")).toBeNull();
  });

  test("refuses a helper whose digest is not in the sums", async () => {
    const build = await fetchHelperBuild({
      dir,
      baseUrl: "https://x/v1",
      fetch: release({ ...files(), "pane-ade-host-linux-x64": "tampered" }),
    });
    await expect(build?.artifactFor("linux-x64")).rejects.toThrow(/has digest/);
  });

  test("refuses an id that the sums do not name", async () => {
    const build = await fetchHelperBuild({
      dir,
      baseUrl: "https://x/v1",
      fetch: release({ ...files(), "helper-id": "ffffffffffffffff\n" }),
    });
    expect(build).toBeNull();
  });

  test("re-downloads a cached helper that changed", async () => {
    const options = { dir, baseUrl: "https://x/v1", fetch: release(files()) };
    const file = await (await fetchHelperBuild(options))?.artifactFor("linux-x64");
    await writeFile(file ?? "", "changed");
    const again = await (await fetchHelperBuild(options))?.artifactFor("linux-x64");
    expect(again && (await readFile(again, "utf8"))).toBe(HELPER);
  });

  test("keeps the last run's id when the release cannot be reached", async () => {
    await fetchHelperBuild({ dir, baseUrl: "https://x/v1", fetch: release(files()) });
    const offline = await fetchHelperBuild({
      dir,
      baseUrl: "https://x/v1",
      fetch: () => Promise.reject(new Error("offline")),
    });
    expect(offline?.id).toBe(ID);
  });

  test("has no build when the release has none and nothing was downloaded", async () => {
    expect(await fetchHelperBuild({ dir, baseUrl: "https://x/v1", fetch: release({}) })).toBeNull();
  });

  test("refuses a file over the size cap", async () => {
    const big = new Response(new Blob([new Uint8Array(70 * 1024)]));
    const build = await fetchHelperBuild({
      dir,
      baseUrl: "https://x/v1",
      fetch: async () => big,
    });
    expect(build).toBeNull();
  });
});
