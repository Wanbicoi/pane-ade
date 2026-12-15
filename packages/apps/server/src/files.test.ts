import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdtemp, rm, symlink, writeFile as writeDisk } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Host } from "@pane-ade/core";
import { createHostLookup, createLocalHost } from "@pane-ade/host";
import { createWorkspaceLookup } from "@pane-ade/workspace";
import { createFileRoutes } from "./files.ts";

const roots: string[] = [];

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pane-ade-files-"));
  roots.push(root);
  return root;
}

function lookup(hostId = "local", configured: readonly Host[] = []) {
  const record = {
    id: "w1",
    name: "w1",
    host: hostId,
    icon: "folder-open",
    path: "/",
    createdAt: 0,
    updatedAt: 0,
  };
  return createWorkspaceLookup(
    {
      list: async () => [record],
      get: async (id) => (id === "w1" ? record : null),
      getActiveId: async () => "w1",
    },
    createHostLookup(configured),
  );
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

function routes(hostId = "local", configured: readonly Host[] = [], maxBytes = DEFAULT_MAX_BYTES) {
  return createFileRoutes(lookup(hostId, configured), () => maxBytes);
}

function url(path: string, workspaceId: string | null = "w1"): string {
  const workspaceParam = workspaceId === null ? "" : `workspace=${workspaceId}&`;
  return `http://localhost/api/file?${workspaceParam}path=${encodeURIComponent(path)}`;
}

function get(path: string, headers: Record<string, string> = {}): Request {
  return new Request(url(path), { headers });
}

function put(path: string, body: string): Request {
  return new Request(url(path), { method: "PUT", body });
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe("file content routes", () => {
  test("reads a file", async () => {
    const root = await workspace();
    const file = join(root, "README.md");
    await writeDisk(file, "# hello\n");
    const [route] = routes();
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await response?.text()).toBe("# hello\n");
  });

  test("returns 304 for a matching etag", async () => {
    const root = await workspace();
    const file = join(root, "a.txt");
    await writeDisk(file, "one");
    const [route] = routes();
    const first = await route?.handle({ request: get(file) });
    const etag = first?.headers.get("etag") ?? "";
    const second = await route?.handle({ request: get(file, { "if-none-match": etag }) });
    expect(second?.status).toBe(304);
  });

  test("returns 404 for a missing file", async () => {
    const root = await workspace();
    const [route] = routes();
    const response = await route?.handle({ request: get(join(root, "missing.md")) });
    expect(response?.status).toBe(404);
  });

  test.skipIf(process.platform === "win32")(
    "returns 403 for a permission failure, not 404",
    async () => {
      const root = await workspace();
      const file = join(root, "a.md");
      await writeDisk(file, "content");
      const [route] = routes();
      chmodSync(root, 0o000);
      try {
        expect((await route?.handle({ request: get(file) }))?.status).toBe(403);
        expect((await route?.handle({ request: put(file, "new") }))?.status).toBe(403);
      } finally {
        chmodSync(root, 0o755);
      }
    },
  );

  test("returns 400 for a directory", async () => {
    const root = await workspace();
    const [route] = routes();
    const response = await route?.handle({ request: get(root) });
    expect(response?.status).toBe(400);
  });

  test("reads a file outside every workspace", async () => {
    const outside = await workspace();
    const file = join(outside, "notes.txt");
    await writeDisk(file, "outside");
    const [route] = routes();
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("outside");
  });

  test.skipIf(process.platform === "win32")("reads through a symlink to its target", async () => {
    const root = await workspace();
    const outside = await workspace();
    const target = join(outside, "notes.txt");
    await writeDisk(target, "linked");
    const link = join(root, "link.txt");
    await symlink(target, link);
    const [route] = routes();
    const response = await route?.handle({ request: get(link) });
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("linked");
  });

  test("rejects a file over the size cap", async () => {
    const root = await workspace();
    const file = join(root, "big.txt");
    await writeDisk(file, Buffer.alloc(DEFAULT_MAX_BYTES + 1));
    const [route] = routes();
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(400);
  });

  test("reads a file at exactly the configured cap", async () => {
    const root = await workspace();
    const file = join(root, "edge.txt");
    await writeDisk(file, Buffer.alloc(100));
    const [route] = routes("local", [], 100);
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(200);
  });

  test("a lowered cap refuses a file the default would allow", async () => {
    const root = await workspace();
    const file = join(root, "small-cap.txt");
    await writeDisk(file, Buffer.alloc(101));
    const [route] = routes("local", [], 100);
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(400);
  });

  test("an HTML page is capped like any other file", async () => {
    const root = await workspace();
    const file = join(root, "page.html");
    await writeDisk(file, Buffer.alloc(DEFAULT_MAX_BYTES + 1, "a"));
    const [route] = routes();
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(400);
  });

  test("serves images with their content type", async () => {
    const root = await workspace();
    const file = join(root, "pixel.png");
    await writeDisk(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const [route] = routes();
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("image/png");
    expect((await response?.arrayBuffer())?.byteLength).toBe(4);
  });

  test("writes a file", async () => {
    const root = await workspace();
    const file = join(root, "new.md");
    const [route] = routes();
    const response = await route?.handle({ request: put(file, "content") });
    expect(response?.status).toBe(204);
    expect(await Bun.file(file).text()).toBe("content");
  });

  test("writes a file outside every workspace", async () => {
    const outside = await workspace();
    const file = join(outside, "new.md");
    const [route] = routes();
    const response = await route?.handle({ request: put(file, "content") });
    expect(response?.status).toBe(204);
    expect(await Bun.file(file).text()).toBe("content");
  });

  test("returns 400 when the parent directory does not exist", async () => {
    const root = await workspace();
    const [route] = routes();
    const response = await route?.handle({ request: put(join(root, "gone", "new.md"), "x") });
    expect(response?.status).toBe(400);
  });

  test("rejects a write over the size cap", async () => {
    const root = await workspace();
    const file = join(root, "big.txt");
    const [route] = routes();
    const response = await route?.handle({
      request: put(file, "x".repeat(DEFAULT_MAX_BYTES + 1)),
    });
    expect(response?.status).toBe(400);
    expect(await Bun.file(file).exists()).toBe(false);
  });

  test("counts the write cap in bytes, not UTF-16 characters", async () => {
    const root = await workspace();
    const file = join(root, "multibyte.txt");
    // 5.5M characters under the 10 MiB character count, 11 MB encoded.
    const body = "é".repeat(5_500_000);
    expect(body.length).toBeLessThan(DEFAULT_MAX_BYTES);
    expect(Buffer.byteLength(body)).toBeGreaterThan(DEFAULT_MAX_BYTES);
    const [route] = routes();
    const response = await route?.handle({ request: put(file, body) });
    expect(response?.status).toBe(400);
    expect(await Bun.file(file).exists()).toBe(false);
  });

  test("needs the workspace the file belongs to", async () => {
    const root = await workspace();
    const file = join(root, "a.txt");
    await writeDisk(file, "one");
    const [route] = routes();
    const response = await route?.handle({ request: new Request(url(file, null)) });
    expect(response?.status).toBe(400);
    expect(await response?.json()).toEqual({ error: "workspace is required" });
  });

  test("refuses a workspace that does not exist", async () => {
    const [route] = routes();
    const response = await route?.handle({
      request: new Request(url("/tmp/x", "nope")),
    });
    expect(response?.status).toBe(400);
  });

  test("refuses a workspace whose host is not configured instead of reading this machine", async () => {
    const root = await workspace();
    const file = join(root, "a.txt");
    await writeDisk(file, "this machine's file");
    const [route] = routes("ghost");
    const response = await route?.handle({ request: get(file) });
    expect(response?.status).toBe(400);
    expect(await response?.json()).toEqual({ error: "host is not available: ghost" });
  });

  test("only takes an absolute path", async () => {
    const [route] = routes();
    const response = await route?.handle({ request: get("relative/notes.txt") });
    expect(response?.status).toBe(400);
    expect(await response?.json()).toEqual({ error: "path must be absolute" });
  });

  test("expands ~ to the home of the workspace's host, not this server's", async () => {
    const local = createLocalHost();
    const home = await workspace();
    await writeDisk(join(home, "notes.txt"), "from that home");
    const elsewhere: Host = { ...local, id: "elsewhere", home };
    const [route] = routes("elsewhere", [elsewhere]);
    const response = await route?.handle({ request: get("~/notes.txt") });
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("from that home");
  });

  test("serves the file of the workspace's host", async () => {
    const local = createLocalHost();
    const remote: Host = {
      ...local,
      id: "remote",
      fs: {
        ...local.fs,
        realpath: async (path) => path,
        stat: async () => ({
          size: 6,
          mtimeMs: 1,
          isDirectory: false,
          isFile: true,
          isSymlink: false,
        }),
        blob: async () => new Blob(["remote"]),
      },
    };
    const [route] = routes("remote", [remote]);
    const response = await route?.handle({ request: get("/srv/app/notes.txt") });
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("remote");
  });

  test("writes through the workspace's host", async () => {
    const local = createLocalHost();
    const written: Array<{ path: string; data: string }> = [];
    const remote: Host = {
      ...local,
      id: "remote",
      fs: {
        ...local.fs,
        realpath: async (path) => path,
        lstat: async () => {
          throw Object.assign(new Error("none"), { code: "ENOENT" });
        },
        writeFile: async (path, data) => {
          written.push({
            path,
            data: typeof data === "string" ? data : new TextDecoder().decode(data),
          });
        },
      },
    };
    const [route] = routes("remote", [remote]);
    const response = await route?.handle({ request: put("/srv/app/new.txt", "hello") });
    expect(response?.status).toBe(204);
    expect(written).toEqual([{ path: "/srv/app/new.txt", data: "hello" }]);
  });

  test("writes multibyte content below the cap byte for byte", async () => {
    const root = await workspace();
    const file = join(root, "unicode.txt");
    const body = "héllo wörld — ünïcode\n";
    const [route] = routes();
    const response = await route?.handle({ request: put(file, body) });
    expect(response?.status).toBe(204);
    expect(await Bun.file(file).text()).toBe(body);
  });
});
