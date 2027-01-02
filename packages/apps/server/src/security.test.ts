import { describe, expect, test } from "bun:test";
import type { PaneAdeConfig } from "@pane-ade/core";
import { isAllowedOrigin } from "./security.ts";

function config(overrides: Partial<PaneAdeConfig> = {}): PaneAdeConfig {
  return {
    port: 4780,
    host: "127.0.0.1",
    allowedOrigins: [],
    accessToken: "",
    database: "~/.local/state/pane-ade/pane-ade.db",
    keymap: { leader: " ", timeoutMs: 1000, bindings: {} },
    sections: {},
    configDir: "/tmp/pane-ade",
    configPath: null,
    ...overrides,
  };
}

function request(origin?: string): Request {
  const headers: Record<string, string> = origin === undefined ? {} : { origin };
  return new Request("http://127.0.0.1:4780/api/state", { headers });
}

describe("isAllowedOrigin", () => {
  test("allows a request without an Origin header", () => {
    expect(isAllowedOrigin(request(), config())).toBe(true);
  });

  test.each([
    ["http://localhost:4780", "localhost"],
    ["http://127.0.0.1:4780", "IPv4 loopback"],
    ["http://[::1]:4780", "IPv6 loopback"],
    ["HTTP://LOCALHOST:4780", "a case-insensitive scheme and host"],
  ])("allows %s (%s)", (origin) => {
    expect(isAllowedOrigin(request(origin), config())).toBe(true);
  });

  test.each([
    ["http://localhost:5173", "a different port"],
    ["http://localhost", "the default port when the server uses another"],
    ["https://localhost:4780", "an unlisted https origin"],
    ["ftp://localhost:4780", "a non-HTTP protocol"],
    ["http://example.com:4780", "a remote host"],
    ["http://127.0.0.2:4780", "a loopback address other than the configured host"],
    ["http://localhost:4780/files", "a path"],
    ["http://localhost:4780/?query=1", "a query string"],
    ["http://localhost:4780/#hash", "a fragment"],
    ["http://user:secret@localhost:4780", "credentials"],
    ["null", "an opaque origin"],
    ["not a url", "an unparseable origin"],
  ])("rejects %s (%s)", (origin) => {
    expect(isAllowedOrigin(request(origin), config())).toBe(false);
  });

  test("uses the configured port for the default HTTP port", () => {
    expect(isAllowedOrigin(request("http://localhost"), config({ port: 80 }))).toBe(true);
  });

  test("rejects a matching origin when the server is bound to a non-loopback host", () => {
    expect(isAllowedOrigin(request("http://0.0.0.0:4780"), config({ host: "0.0.0.0" }))).toBe(
      false,
    );
    expect(isAllowedOrigin(request("http://10.0.0.5:4780"), config({ host: "10.0.0.5" }))).toBe(
      false,
    );
  });

  describe("allowedOrigins", () => {
    const lan = config({ host: "0.0.0.0", allowedOrigins: ["http://10.0.0.23:4780"] });

    test("allows a listed origin", () => {
      expect(isAllowedOrigin(request("http://10.0.0.23:4780"), lan)).toBe(true);
    });

    test("allows a listed origin on another port, as when a proxy fronts the server", () => {
      const proxied = config({ allowedOrigins: ["http://10.0.0.23:5173"] });
      expect(isAllowedOrigin(request("http://10.0.0.23:5173"), proxied)).toBe(true);
    });

    test.each([
      ["http://10.0.0.24:4780", "another address"],
      ["http://10.0.0.23:4781", "another port of a listed address"],
      ["http://10.0.0.23", "the default port of a listed address"],
      ["https://10.0.0.23:4780", "an unlisted scheme of a listed address"],
      ["http://user:secret@10.0.0.23:4780", "credentials"],
      ["http://10.0.0.23:4780/files", "a path"],
    ])("rejects %s (%s)", (origin) => {
      expect(isAllowedOrigin(request(origin), lan)).toBe(false);
    });

    test("allows a listed https origin", () => {
      const tailnet = config({ allowedOrigins: ["https://machine.tailnet.ts.net"] });
      expect(isAllowedOrigin(request("https://machine.tailnet.ts.net"), tailnet)).toBe(true);
      expect(isAllowedOrigin(request("https://other.tailnet.ts.net"), tailnet)).toBe(false);
    });

    test("allows nothing extra by default", () => {
      expect(isAllowedOrigin(request("http://10.0.0.23:4780"), config())).toBe(false);
    });
  });

  test("still allows a loopback origin when the server is bound to a non-loopback host", () => {
    expect(isAllowedOrigin(request("http://127.0.0.1:4780"), config({ host: "0.0.0.0" }))).toBe(
      true,
    );
  });
});
