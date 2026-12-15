import { expect, test } from "bun:test";
import { z } from "./index.ts";

test("the server entry exposes zod, so a pane validates method params with it", () => {
  const params = z.object({ id: z.string(), width: z.number().int() });
  expect(params.parse({ id: "a", width: 3 })).toEqual({ id: "a", width: 3 });
  expect(params.safeParse({ id: "a", width: 1.5 }).success).toBe(false);
});
