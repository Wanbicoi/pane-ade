import { timingSafeEqual } from "node:crypto";
import { isLoopbackHost } from "./security.ts";

/** The cookie that keeps a remote browser signed in after its first `?token=` visit. */
export const ACCESS_COOKIE = "pane_ade_token";
/** The query parameter that carries the token on the first visit. */
const TOKEN_PARAM = "token";

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/**
 * Decides whether a request may pass the access token. Loopback clients always may, as they
 * did before remote access existed. A remote client needs the token, either as a cookie or once
 * as `?token=`, which sets the cookie and redirects to the same page without the token.
 * Returns the response to send instead of serving the request, or `undefined` to serve it.
 */
export function accessResponse(
  request: Request,
  url: URL,
  remoteAddress: string,
  accessToken: string,
): Response | undefined {
  if (accessToken === "" || isLoopbackHost(remoteAddress)) return undefined;
  const given = url.searchParams.get(TOKEN_PARAM);
  if (given !== null && sameSecret(given, accessToken)) {
    const clean = new URL(url);
    clean.searchParams.delete(TOKEN_PARAM);
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${clean.pathname}${clean.search}`,
        "Set-Cookie": `${ACCESS_COOKIE}=${accessToken}; Path=/; HttpOnly; SameSite=Strict`,
      },
    });
  }
  const cookie = cookieValue(request, ACCESS_COOKIE);
  if (cookie !== undefined && sameSecret(cookie, accessToken)) return undefined;
  return new Response("an access token is required; open the server with ?token=<token>", {
    status: 401,
  });
}
