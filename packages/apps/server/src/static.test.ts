import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createStaticHandler, type EmbeddedFiles } from "./static.ts";

const dirs: string[] = [];

function build(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-static-"));
  dirs.push(dir);
  return dir;
}

function builtBundle(): string {
  const dir = build();
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>pane-ade shell</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log('app');");
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe("static bundle", () => {
  test("serves index.html at the root", async () => {
    const response = await createStaticHandler(builtBundle())("/");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toContain("pane-ade shell");
  });

  test("serves a built asset with its bytes", async () => {
    const response = await createStaticHandler(builtBundle())("/assets/app.js");

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("console.log('app');");
  });

  test("a dotless route falls back to index.html for the SPA", async () => {
    const response = await createStaticHandler(builtBundle())("/workspace/w1/pane/p2");

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("pane-ade shell");
  });

  test("a missing asset is a 404 instead of the SPA fallback", async () => {
    const response = await createStaticHandler(builtBundle())("/assets/missing.js");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("not found");
  });
});

function bundleWithGzipCopies(): string {
  const dir = builtBundle();
  for (const name of ["index.html", join("assets", "app.js")]) {
    writeFileSync(join(dir, `${name}.gz`), gzipSync(readFileSync(join(dir, name))));
  }
  return dir;
}

describe("static compression and cache", () => {
  test("serves the gzip copy when the client accepts gzip", async () => {
    const response = await createStaticHandler(bundleWithGzipCopies())(
      "/assets/app.js",
      "gzip, deflate, br",
    );

    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("content-type")).toContain("javascript");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString()).toBe(
      "console.log('app');",
    );
  });

  test("serves plain bytes when gzip is refused with q=0", async () => {
    const response = await createStaticHandler(bundleWithGzipCopies())(
      "/assets/app.js",
      "gzip;q=0, identity",
    );

    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toBe("console.log('app');");
  });

  test("serves plain bytes when the client sends no Accept-Encoding", async () => {
    const response = await createStaticHandler(bundleWithGzipCopies())("/assets/app.js");

    expect(response.headers.get("content-encoding")).toBeNull();
    expect(await response.text()).toBe("console.log('app');");
  });

  test("a hashed asset is cached for a year", async () => {
    const response = await createStaticHandler(builtBundle())("/assets/app.js");

    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  test("the shell is revalidated on every load", async () => {
    const response = await createStaticHandler(builtBundle())("/");

    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  test("the gzip copy of the shell is served to a client that accepts it", async () => {
    const response = await createStaticHandler(bundleWithGzipCopies())("/", "gzip");

    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString()).toContain(
      "pane-ade shell",
    );
  });
});

describe("static without a build", () => {
  test("the root asks for a build instead of failing", async () => {
    const response = await createStaticHandler(build())("/");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toContain("bun run build");
  });

  test("a dotless route asks for a build too", async () => {
    const response = await createStaticHandler(build())("/workspace/w1");

    expect(await response.text()).toContain("bun run build");
  });

  test("an asset request is still a 404", async () => {
    const response = await createStaticHandler(build())("/assets/app.js");

    expect(response.status).toBe(404);
  });
});

describe("static traversal-shaped paths", () => {
  // NOTE: `URL` resolves raw dot segments before the handler sees `pathname`, so the
  // shapes that can reach it keep the dots percent-encoded. The handler joins
  // the path as-is and never decodes it, so an encoded traversal either misses
  // as a file or falls back to the shell — never a file outside the bundle.
  test("an encoded parent segment with an extension is a 404", async () => {
    const response = await createStaticHandler(builtBundle())("/assets/%2e%2e/secret.txt");

    expect(response.status).toBe(404);
  });

  test("an encoded traversal without an extension gets the shell, not a file", async () => {
    const response = await createStaticHandler(builtBundle())("/assets/%2e%2e/%2e%2e/etc/passwd");

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("pane-ade shell");
  });

  test("an encoded slash traversal is a 404", async () => {
    const response = await createStaticHandler(builtBundle())("/..%2f..%2fetc%2fpasswd");

    expect(response.status).toBe(404);
  });

  test("a backslash traversal is a 404", async () => {
    const response = await createStaticHandler(builtBundle())("/..\\..\\etc\\passwd");

    expect(response.status).toBe(404);
  });
});

// A compiled program holds the build as files named by URL path, wherever each is stored.
function embeddedBundle(): EmbeddedFiles {
  const dir = bundleWithGzipCopies();
  return Object.fromEntries(
    ["index.html", "assets/app.js"].flatMap((name) => [
      [`/${name}`, join(dir, name)],
      [`/${name}.gz`, join(dir, `${name}.gz`)],
    ]),
  );
}

describe("static from embedded files", () => {
  test("serves the shell at the root and for a deep route", async () => {
    const serve = createStaticHandler(embeddedBundle());

    expect(await (await serve("/")).text()).toContain("pane-ade shell");
    expect(await (await serve("/workspace/w1/pane/p2")).text()).toContain("pane-ade shell");
  });

  test("serves a hashed asset as immutable, gzipped when accepted", async () => {
    const serve = createStaticHandler(embeddedBundle());
    const response = await serve("/assets/app.js", "gzip");

    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString()).toBe(
      "console.log('app');",
    );
  });

  test("a file the build lacks is a 404", async () => {
    const response = await createStaticHandler(embeddedBundle())("/assets/missing.js");

    expect(response.status).toBe(404);
  });

  test("an empty embed asks for a build", async () => {
    const response = await createStaticHandler({})("/");

    expect(await response.text()).toContain("bun run build");
  });
});
