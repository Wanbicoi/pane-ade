import { httpErrorReply } from "@pane-ade/core";
import type { PaneHttpRequest } from "@pane-ade/sdk/server";
import { z } from "zod";
import { HOST_MODULES, hostModuleFromFile, hostModuleStub } from "./host-modules.ts";
import type { UserPane, UserPaneHost } from "./load.ts";
import { callPaneMethod } from "./method-schemas.ts";
import { paneLog } from "./pane-log.ts";

interface PaneRoute {
  resource: string;
  handle(context: { request: Request }): Response | Promise<Response>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const JS = "text/javascript; charset=utf-8";

const reportBodySchema = z.object({ message: z.string().min(1) });

const callBodySchema = z.object({ method: z.string(), params: z.unknown().optional() });

// @unit loader.user-pane-route Serve user panes over the HTTP data plane
// `GET /api/user-panes` lists them for the shell; `_host/` serves the
// host-module stubs; `<id>/client.js` serves a pane's bundle; `<id>/call`
// forwards a method call to its server process; `<id>/http/` forwards raw
// HTTP; `<id>/report` logs a browser-side error under the pane. Everything
// is looked up per request, so a dropped pane 404s.
export function createPaneRoute(host: UserPaneHost): PaneRoute {
  // NOTE: A user pane's failure is that pane's problem, so the log
  // keeps the cause while the client gets a body safe to show.
  function failure(pane: UserPane, error: unknown): Response {
    const reply = httpErrorReply(error, {
      warn: (message) => paneLog(pane.descriptor.id).warn(`server: ${message}`),
      error: (message) => paneLog(pane.descriptor.id).error(`server: ${message}`),
    });
    return json(reply.body, reply.status);
  }

  return {
    resource: "user-panes",
    async handle({ request }) {
      const url = new URL(request.url);
      const segments = url.pathname.split("/").filter(Boolean).slice(2);
      const [first, second, ...rest] = segments;

      if (first === undefined) {
        if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
        return json({
          userPanes: host.panes().map((pane) => ({
            id: pane.descriptor.id,
            slot: pane.descriptor.slot,
            version: pane.descriptor.version,
            client: pane.hasClient ? `/api/user-panes/${pane.descriptor.id}/client.js` : null,
          })),
          hostModules: HOST_MODULES,
        });
      }

      if (first === "_host") {
        const specifier = second ? hostModuleFromFile(second) : null;
        if (!specifier) return json({ error: "unknown host module" }, 404);
        return new Response(await hostModuleStub(specifier), {
          headers: { "content-type": JS, "cache-control": "no-cache" },
        });
      }

      const pane = host.pane(first);
      if (!pane) return json({ error: `no such pane: ${first}` }, 404);

      if (second === "client.js" && request.method === "GET") {
        if (!pane.hasClient) return json({ error: "pane has no client" }, 404);
        const built = await pane.clientCode();
        if (!built.ok) return json({ error: built.error }, 500);
        return new Response(built.code, {
          headers: { "content-type": JS, "cache-control": "no-cache" },
        });
      }

      if (second === "report" && request.method === "POST") {
        const body = reportBodySchema.safeParse(await request.json().catch(() => null));
        if (!body.success) return json({ error: "body must be { message: string }" }, 400);
        const message = body.data.message.slice(0, 4000);
        paneLog(pane.descriptor.id).error(`client: ${message}`);
        return json({ ok: true });
      }

      const server = pane.server;
      if (second === "call" && request.method === "POST") {
        if (!server) return json({ error: "pane has no server" }, 404);
        const body = callBodySchema.safeParse(await request.json().catch(() => null));
        if (!body.success) {
          return json({ error: "body must be { method: string, params?: unknown }" }, 400);
        }
        try {
          const { method, params } = body.data;
          // @call loader.call-pane-method Run one method on a user pane's server, checked both ways
          const result = await callPaneMethod(pane, method, params);
          return json({ result });
        } catch (error) {
          return failure(pane, error);
        }
      }

      if (second === "http") {
        if (!server) return json({ error: "pane has no server" }, 404);
        const forwarded: PaneHttpRequest = {
          method: request.method,
          path: `/${rest.join("/")}`,
          query: Object.fromEntries(url.searchParams),
          headers: Object.fromEntries(request.headers),
          body: request.method === "GET" || request.method === "HEAD" ? null : await request.text(),
        };
        try {
          const reply = await server.http(forwarded);
          const body =
            reply.bodyBase64 !== undefined
              ? Buffer.from(reply.bodyBase64, "base64")
              : (reply.body ?? "");
          return new Response(body, { status: reply.status ?? 200, headers: reply.headers });
        } catch (error) {
          return failure(pane, error);
        }
      }

      return json({ error: "not found" }, 404);
    },
  };
}
