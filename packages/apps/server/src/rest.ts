import { readCustomCss } from "@pane-ade/config";
import { httpErrorReply, isColorScheme, type PaneAdeConfig, VERSION } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { PaneAdeServices } from "./services.ts";

const log = createLogger("http");

type RestHandler = (request: Request, pathSegments: string[]) => Promise<Response>;

// @unit server.rest-routes Route the HTTP data plane
// Serves health, custom CSS, and pane-owned content routes. The
// tRPC control plane is mounted separately in `index.ts`; WS stays the
// push channel.
export function createRestHandler(
  config: PaneAdeConfig,
  services: Pick<PaneAdeServices, "routes">,
): RestHandler {
  const { routes } = services;

  async function route(request: Request, pathSegments: string[]): Promise<Response> {
    const [resource] = pathSegments;
    const method = request.method;

    if (resource === "health" && method === "GET") {
      return json({ ok: true, version: VERSION });
    }

    if (resource === "custom-css" && method === "GET") {
      // NOTE: A missing or unknown scheme is light: the stylesheet link must always resolve to something.
      const params = new URL(request.url).searchParams;
      const asked = params.get("scheme");
      const scheme = isColorScheme(asked) ? asked : "light";
      const result = readCustomCss(config, scheme, params.get("theme"));
      if (!result) return new Response("", { status: 204 });
      return new Response(result.css, {
        headers: {
          "content-type": "text/css; charset=utf-8",
          etag: `"${Math.floor(result.mtime)}"`,
          "cache-control": "no-cache",
        },
      });
    }

    for (const route of routes) {
      if (route.resource === resource) {
        return route.handle({ request });
      }
    }

    return notFound();
  }

  async function rest(request: Request, pathSegments: string[]): Promise<Response> {
    try {
      return await route(request, pathSegments);
    } catch (error) {
      const reply = httpErrorReply(error, { warn: log.warn, error: log.error });
      return json(reply.body, reply.status);
    }
  }

  return rest;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function notFound(): Response {
  return json({ error: "not found" }, 404);
}
