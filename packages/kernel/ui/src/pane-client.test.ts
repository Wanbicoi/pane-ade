import { afterEach, expect, test } from "bun:test";
import { z } from "zod";
import { paneClient } from "./panes.ts";

const methods = {
  list: { result: z.array(z.string()) },
  create: { params: z.object({ title: z.string() }), result: z.object({ id: z.string() }) },
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a typed call posts the method and params and returns the result", async () => {
  let posted: unknown;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    posted = JSON.parse(String(init.body));
    return Response.json({ result: { id: "a" } });
  }) as unknown as typeof fetch;

  const todo = paneClient<typeof methods>("todo");
  const created = await todo.call("create", { title: "milk" });

  expect(posted).toEqual({ method: "create", params: { title: "milk" } });
  const id: string = created.id;
  expect(id).toBe("a");
});

test("a method with no params is called with just its name", async () => {
  globalThis.fetch = (async () => Response.json({ result: ["a"] })) as unknown as typeof fetch;

  const todo = paneClient<typeof methods>("todo");

  expect(await todo.call("list")).toEqual(["a"]);
  // @ts-expect-error `create` declares params, so a call without them does not compile; keep it while paneClient checks params.
  void (() => todo.call("create"));
  // @ts-expect-error `nope` is not a declared method; keep it while paneClient checks names.
  void (() => todo.call("nope"));
});
