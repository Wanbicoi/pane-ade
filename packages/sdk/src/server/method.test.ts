import { expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { INVALID_PARAMS_CODE, method, type PaneHostContext, z } from "./index.ts";

const ctx = {} as PaneHostContext;
const create = method(z.object({ title: z.string().min(1) }), (params) => params.title.length);

test("a method hands its handler the parsed params", async () => {
  expect(await create({ title: "milk" }, ctx)).toBe(4);
});

test("a call that breaks the schema fails as an expected error naming the field", () => {
  try {
    create({ title: "" }, ctx);
    throw new Error("expected a throw");
  } catch (error) {
    expect(error).toBeInstanceOf(PaneAdeError);
    expect((error as PaneAdeError).code).toBe(INVALID_PARAMS_CODE);
    expect((error as PaneAdeError).message).toStartWith("invalid params: title: ");
  }
});
