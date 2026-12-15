import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PaneAdeConfig, PaneAdeError, VERSION } from "@pane-ade/core";
import type { ServerRoute } from "@pane-ade/sdk/server";
import { createRestHandler } from "./rest.ts";

const dirs: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-rest-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function handler(routes: ServerRoute[] = [], sections: Record<string, unknown> = {}) {
  return createRestHandler({ sections } as PaneAdeConfig, { routes });
}

function get(path: string, method = "GET"): Request {
  return new Request(`http://localhost${path}`, { method });
}

const request = new Request("http://localhost/api/demo");

describe("rest error replies", () => {
  test("an PaneAdeError is a 400 carrying its message and logs at warn", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const rest = handler([
        {
          resource: "demo",
          handle: () => {
            throw new PaneAdeError('invalid demo value "x"');
          },
        },
      ]);

      const response = await rest(request, ["demo"]);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'invalid demo value "x"' });
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  test("an unexpected error is a generic 500 and the cause is logged", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const rest = handler([
        {
          resource: "demo",
          handle: () => {
            throw new Error("sqlite: no such table secret");
          },
        },
      ]);

      const response = await rest(request, ["demo"]);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "internal server error" });
      expect(logged.mock.calls.flat().join(" ")).toContain("sqlite: no such table secret");
    } finally {
      logged.mockRestore();
    }
  });

  test("a thrown non-Error is a generic 500 too", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const rest = handler([
        {
          resource: "demo",
          handle: () => {
            throw "boom";
          },
        },
      ]);

      const response = await rest(request, ["demo"]);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "internal server error" });
      expect(logged.mock.calls.flat().join(" ")).toContain("boom");
    } finally {
      logged.mockRestore();
    }
  });
});

describe("rest health", () => {
  test("answers ok and the version", async () => {
    const response = await handler()(get("/api/health"), ["health"]);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({ ok: true, version: VERSION });
  });

  test("answers only GET", async () => {
    const response = await handler()(get("/api/health", "POST"), ["health"]);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not found" });
  });
});

describe("rest custom css", () => {
  const themes = (light: string, dark: string) => ({
    ui: {
      themes: [
        { name: "day", css: light, scheme: "light" },
        { name: "night", css: dark, scheme: "dark" },
      ],
    },
  });
  const css = (sections: Record<string, unknown>, scheme?: string) =>
    handler([], sections)(get(`/api/custom-css${scheme ? `?scheme=${scheme}` : ""}`), [
      "custom-css",
    ]);

  test("serves the css with its mtime as etag", async () => {
    const path = join(workspace(), "custom.css");
    writeFileSync(path, "body { color: red; }\n");

    const response = await css(themes(path, path), "light");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("etag")).toMatch(/^"\d+"$/);
    expect(await response.text()).toBe("body { color: red; }\n");
  });

  test("serves the theme of the requested scheme, light when none is named", async () => {
    const light = join(workspace(), "day.css");
    const dark = join(workspace(), "night.css");
    writeFileSync(light, "/* day */");
    writeFileSync(dark, "/* night */");

    expect(await (await css(themes(light, dark), "dark")).text()).toBe("/* night */");
    expect(await (await css(themes(light, dark), "light")).text()).toBe("/* day */");
    expect(await (await css(themes(light, dark))).text()).toBe("/* day */");
  });

  const serveNamed = async (query: string) => {
    const light = join(workspace(), "day.css");
    const dark = join(workspace(), "night.css");
    writeFileSync(light, "/* day */");
    writeFileSync(dark, "/* night */");
    const request = get(`/api/custom-css?${query}`);
    return (await handler([], themes(light, dark))(request, ["custom-css"])).text();
  };

  test("a named theme wins over the scheme's default", async () => {
    expect(await serveNamed("scheme=light&theme=night")).toBe("/* night */");
  });

  test("an unknown theme name falls back to the scheme's default", async () => {
    expect(await serveNamed("scheme=light&theme=nope")).toBe("/* day */");
  });

  test("answers 204 when no theme is configured", async () => {
    const response = await handler()(get("/api/custom-css"), ["custom-css"]);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });

  test("answers 204 when the scheme has no theme", async () => {
    const light = join(workspace(), "day.css");
    writeFileSync(light, "/* day */");

    const response = await css(
      { ui: { themes: [{ name: "day", css: light, scheme: "light" }] } },
      "dark",
    );

    expect(response.status).toBe(204);
  });

  test("answers 204 when the configured file is gone", async () => {
    const path = join(workspace(), "gone.css");

    expect((await css(themes(path, path), "light")).status).toBe(204);
  });

  test("serves a css file well past the old 64KB cap", async () => {
    const path = join(workspace(), "big.css");
    writeFileSync(path, "a".repeat(200 * 1024));

    const response = await css(themes(path, path), "light");

    expect(response.status).toBe(200);
  });

  test("an oversize css file is a 400 that names the limit", async () => {
    const path = join(workspace(), "huge.css");
    writeFileSync(path, "a".repeat(1024 * 1024 + 1));

    const response = await css(themes(path, path), "light");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: `theme css exceeds 1MB: ${path}` });
  });
});

describe("rest dispatch", () => {
  test("hands a known resource the original request", async () => {
    const seen: Request[] = [];
    const rest = handler([
      {
        resource: "files",
        handle: ({ request: incoming }) => {
          seen.push(incoming);
          return new Response("content", { status: 200 });
        },
      },
    ]);
    const incoming = get("/api/files/w/a.txt?mode=raw");

    const response = await rest(incoming, ["files", "w", "a.txt"]);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("content");
    expect(seen).toEqual([incoming]);
  });

  test("an unknown resource is a 404", async () => {
    const response = await handler()(get("/api/nope"), ["nope"]);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not found" });
  });
});
