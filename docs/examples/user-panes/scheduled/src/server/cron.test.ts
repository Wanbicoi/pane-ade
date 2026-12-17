import { expect, test } from "bun:test";
import { nextCronRun } from "./cron.ts";

test("calculates the next occurrence of a five-field cron in local time", () => {
  const next = nextCronRun("* * * * *");
  expect(next).toBeInstanceOf(Date);
  expect(next?.getSeconds()).toBe(0);
});

test("rejects invalid cron expressions", () => {
  expect(() => nextCronRun("not cron")).toThrow();
});
