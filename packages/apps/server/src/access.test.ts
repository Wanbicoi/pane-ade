import { describe, expect, test } from "bun:test";
import { ACCESS_COOKIE, accessResponse } from "./access.ts";

const TOKEN = "s3cret-token";
const LAN = "192.168.1.20";

function request(path: string, cookie?: string): { request: Request; url: URL } {
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = cookie;
  return {
    request: new Request(`http://10.0.0.5:4780${path}`, { headers }),
    url: new URL(`http://10.0.0.5:4780${path}`),
  };
}

describe("accessResponse", () => {
  test("serves a loopback client with or without a token", () => {
    const { request: req, url } = request("/");
    expect(accessResponse(req, url, "127.0.0.1", TOKEN)).toBeUndefined();
    expect(accessResponse(req, url, "::1", TOKEN)).toBeUndefined();
  });

  test("serves everyone when no token is set", () => {
    const { request: req, url } = request("/");
    expect(accessResponse(req, url, LAN, "")).toBeUndefined();
  });

  test("refuses a remote client with no token", () => {
    const { request: req, url } = request("/trpc/x");
    const response = accessResponse(req, url, LAN, TOKEN);
    expect(response?.status).toBe(401);
  });

  test("the token in the URL sets the cookie and redirects without the token", () => {
    const { request: req, url } = request(`/?token=${TOKEN}&theme=dark`);
    const response = accessResponse(req, url, LAN, TOKEN);
    expect(response?.status).toBe(302);
    expect(response?.headers.get("location")).toBe("/?theme=dark");
    expect(response?.headers.get("set-cookie")).toContain(`${ACCESS_COOKIE}=${TOKEN}`);
    expect(response?.headers.get("set-cookie")).toContain("HttpOnly");
  });

  test("a wrong token in the URL is refused", () => {
    const { request: req, url } = request("/?token=guess");
    expect(accessResponse(req, url, LAN, TOKEN)?.status).toBe(401);
  });

  test("a remote client with the right cookie is served", () => {
    const { request: req, url } = request("/ws", `other=1; ${ACCESS_COOKIE}=${TOKEN}`);
    expect(accessResponse(req, url, LAN, TOKEN)).toBeUndefined();
  });

  test("a remote client with a wrong cookie is refused", () => {
    const { request: req, url } = request("/ws", `${ACCESS_COOKIE}=guess`);
    expect(accessResponse(req, url, LAN, TOKEN)?.status).toBe(401);
  });
});
