import { expect, test } from "bun:test";
import { moveBefore, shiftTarget } from "./order.ts";

test("moves an item before another", () => {
  expect(moveBefore(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
});

test("moves an item last when no item follows it", () => {
  expect(moveBefore(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
});

test("moving an item before itself changes nothing", () => {
  expect(moveBefore(["a", "b"], "b", "b")).toEqual(["a", "b"]);
});

test("refuses an unknown item", () => {
  expect(() => moveBefore(["a"], "x", null)).toThrow("No item x");
  expect(() => moveBefore(["a"], "a", "x")).toThrow("No item x");
});

test("shifting up lands before the previous item", () => {
  expect(shiftTarget(["a", "b", "c"], "c", -1)).toBe("b");
});

test("shifting down lands before the item after the next, or last", () => {
  expect(shiftTarget(["a", "b", "c"], "a", 1)).toBe("c");
  expect(shiftTarget(["a", "b", "c"], "b", 1)).toBeNull();
});

test("shifting past either end makes no move", () => {
  expect(shiftTarget(["a", "b"], "a", -1)).toBeUndefined();
  expect(shiftTarget(["a", "b"], "b", 1)).toBeUndefined();
  expect(shiftTarget(["a"], "x", 1)).toBeUndefined();
});
