import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import type { PaneMethodSchemas } from "@pane-ade/sdk";
import { z } from "zod";
import type { UserPane, UserPaneHost } from "./load.ts";
import { createPaneRoute } from "./routes.ts";
import { captureLog } from "./test-support.ts";

function pane(server: { call(): Promise<unknown> }, schemas?: PaneMethodSchemas): UserPane {
  return {
    descriptor: { id: "demo" },
    server,
    methodSchemas: () => schemas,
  } as unknown as UserPane;
}

function host(loaded: UserPane): UserPaneHost {
  return {
    panes: () => [loaded],
    pane: (id: string) => (id === "demo" ? loaded : undefined),
  } as unknown as UserPaneHost;
}

function callRequest(): Request {
  return new Request("http://localhost/api/user-panes/demo/call", {
    method: "POST",
    body: JSON.stringify({ method: "hello" }),
  });
}

describe("pane route errors", () => {
  test("an PaneAdeError from a pane server is a 400 carrying its message", async () => {
    const route = createPaneRoute(
      host(
        pane({
          call: async () => {
            throw new PaneAdeError("params.name is required");
          },
        }),
      ),
    );

    const response = await route.handle({ request: callRequest() });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "params.name is required" });
  });

  test("params that break the declared schema are a 400 and never reach the server", async () => {
    let called = false;
    const route = createPaneRoute(
      host(
        pane(
          {
            call: async () => {
              called = true;
              return null;
            },
          },
          { hello: { params: z.object({ name: z.string() }) } },
        ),
      ),
    );

    const response = await route.handle({ request: callRequest() });

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toStartWith("invalid params: ");
    expect(called).toBe(false);
  });

  test("a result that breaks the declared schema is a generic 500", async () => {
    captureLog();
    const route = createPaneRoute(
      host(
        pane(
          { call: async () => ({ n: "x" }) },
          { hello: { result: z.object({ n: z.number() }) } },
        ),
      ),
    );

    const response = await route.handle({ request: callRequest() });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal server error" });
  });

  test("a method with no declared schema passes through", async () => {
    const route = createPaneRoute(host(pane({ call: async () => 7 }, { other: {} })));

    const response = await route.handle({ request: callRequest() });

    expect(await response.json()).toEqual({ result: 7 });
  });

  test("an unexpected error is a generic 500 and the log keeps the cause", async () => {
    const logged = captureLog();
    const route = createPaneRoute(
      host(
        pane({
          call: async () => {
            throw new Error("child process exploded at /secret/path");
          },
        }),
      ),
    );

    const response = await route.handle({ request: callRequest() });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal server error" });
    expect(
      logged
        .entries()
        .map((entry) => entry.message)
        .join(" "),
    ).toContain("child process exploded at /secret/path");
  });
});
