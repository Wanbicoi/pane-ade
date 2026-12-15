import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  closeSync,
  ftruncateSync,
  mkdtempSync,
  openSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Workspace } from "@pane-ade/sdk";
import { createHostLookup } from "../../../../kernel/host/src/index.ts";
import { createWorkspaceLookup } from "../../../../kernel/workspace/src/paths.ts";
import { createMediaRoutes } from "./routes.ts";

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const dirs: string[] = [];
const servers: ReturnType<typeof Bun.serve>[] = [];

function workspace(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-media-")));
  dirs.push(dir);
  return dir;
}

function lookup(root: string) {
  const workspace: Workspace = {
    id: "w1",
    name: "w1",
    host: "local",
    icon: "folder-open",
    path: root,
    createdAt: 0,
    updatedAt: 0,
  };
  return createWorkspaceLookup(
    {
      list: async () => [workspace],
      get: async () => workspace,
      getActiveId: async () => "w1",
    },
    createHostLookup(),
  );
}

/*
 * NOTE: Range and HEAD are applied by Bun.serve for `Bun.file` bodies, so the tests
 * go through a real server instead of calling the route handler directly.
 */
async function withServer<T>(root: string, run: (base: string) => Promise<T>): Promise<T> {
  const [route] = createMediaRoutes(lookup(root));
  if (!route) throw new Error("media route missing");
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => route.handle({ request }),
  });
  servers.push(server);
  try {
    return await run(server.url.origin);
  } finally {
    server.stop(true);
  }
}

function mediaUrl(base: string, path: string): string {
  return `${base}/media?workspace=w1&path=${encodeURIComponent(path)}`;
}

afterEach(() => {
  while (servers.length > 0) servers.pop()?.stop(true);
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe("media route", () => {
  test("serves an image with the allowlisted type and hardening headers", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    writeFileSync(file, bytes);

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, file));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(response.headers.get("etag")).not.toBeNull();
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes));
    });
  });

  test("answers HEAD with metadata and no body", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    writeFileSync(file, Buffer.alloc(64, 1));

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, file), { method: "HEAD" });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-length")).toBe("64");
      expect(await response.arrayBuffer()).toHaveLength(0);
    });
  });

  test("honors a single range request", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    writeFileSync(file, Buffer.alloc(1000, 7));

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, file), { headers: { range: "bytes=100-199" } });
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 100-199/1000");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(await response.arrayBuffer()).toHaveLength(100);
    });
  });

  test("rejects an unsatisfiable range", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    writeFileSync(file, Buffer.alloc(100, 1));

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, file), { headers: { range: "bytes=500-" } });
      expect(response.status).toBe(416);
    });
  });

  test("returns 304 for a matching etag", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    writeFileSync(file, Buffer.alloc(10, 1));

    await withServer(root, async (base) => {
      const first = await fetch(mediaUrl(base, file));
      const etag = first.headers.get("etag");
      expect(etag).not.toBeNull();
      await first.arrayBuffer();

      const second = await fetch(mediaUrl(base, file), {
        headers: { "if-none-match": etag as string },
      });
      expect(second.status).toBe(304);
    });
  });

  test("serves video and treats mov as unsupported", async () => {
    const root = workspace();
    const video = join(root, "clip.webm");
    writeFileSync(video, Buffer.alloc(128, 2));
    const mov = join(root, "clip.mov");
    writeFileSync(mov, Buffer.alloc(8, 2));

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, video));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("video/webm");
      expect((await fetch(mediaUrl(base, mov))).status).toBe(415);
    });
  });

  test("sets a CSP header on SVG only", async () => {
    const root = workspace();
    const svg = join(root, "a.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await withServer(root, async (base) => {
      const response = await fetch(mediaUrl(base, svg));
      expect(response.headers.get("content-type")).toBe("image/svg+xml");
      expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    });
  });

  test("rejects a missing path and unsupported files", async () => {
    const root = workspace();
    const html = join(root, "page.html");
    writeFileSync(html, "<script>alert(1)</script>");

    await withServer(root, async (base) => {
      expect((await fetch(`${base}/media`)).status).toBe(400);
      expect((await fetch(mediaUrl(base, html))).status).toBe(415);
    });
  });

  test("serves a media file outside every workspace", async () => {
    const root = workspace();
    const outside = workspace();
    const file = join(outside, "a.png");
    writeFileSync(file, Buffer.alloc(4, 1));

    await withServer(root, async (base) => {
      expect((await fetch(mediaUrl(base, file))).status).toBe(200);
    });
  });

  test.skipIf(process.platform === "win32")(
    "judges a symlink by the file it points to",
    async () => {
      const root = workspace();
      const link = join(root, "escape.png");
      symlinkSync("/etc/hostname", link);

      await withServer(root, async (base) => {
        expect((await fetch(mediaUrl(base, link))).status).toBe(415);
      });
    },
  );

  test.skipIf(process.platform === "win32")(
    "returns 403 for a permission failure and 404 for a missing file",
    async () => {
      const root = workspace();
      const file = join(root, "a.png");
      writeFileSync(file, Buffer.alloc(4, 1));

      await withServer(root, async (base) => {
        expect((await fetch(mediaUrl(base, join(root, "missing.png")))).status).toBe(404);
        chmodSync(root, 0o000);
        try {
          expect((await fetch(mediaUrl(base, file))).status).toBe(403);
        } finally {
          chmodSync(root, 0o755);
        }
      });
    },
  );

  test("rejects a file over the image cap", async () => {
    const root = workspace();
    const file = join(root, "big.png");
    const fd = openSync(file, "w");
    ftruncateSync(fd, MAX_IMAGE_BYTES + 1);
    closeSync(fd);

    await withServer(root, async (base) => {
      expect((await fetch(mediaUrl(base, file))).status).toBe(413);
    });
  });

  test("rejects methods other than GET and HEAD", async () => {
    const root = workspace();
    const file = join(root, "a.png");
    writeFileSync(file, Buffer.alloc(4, 1));

    await withServer(root, async (base) => {
      expect((await fetch(mediaUrl(base, file), { method: "POST" })).status).toBe(405);
    });
  });
});
