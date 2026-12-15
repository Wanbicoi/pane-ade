import { describe, expect, test } from "bun:test";
import { KERNEL } from "./kernel.ts";

const contract = KERNEL.contract;
if (!contract) throw new Error("the kernel key has no contract");

const startPaneResult = contract.methods.startPane?.result;
const restartPaneResult = contract.methods.restartPane?.result;
if (!startPaneResult || !restartPaneResult)
  throw new Error("the kernel contract lacks a pane method");

describe("kernel contract: startPane result", () => {
  test("accepts a started pane and its replay", () => {
    const result = { started: true, info: { paneId: "p1", running: true }, replay: { data: "x" } };
    expect(startPaneResult.safeParse(result).success).toBe(true);
  });

  test("accepts an attached pane with no replay", () => {
    expect(startPaneResult.safeParse({ started: false, info: { paneId: "p1" } }).success).toBe(
      true,
    );
  });

  test("accepts null, the wire form of a pane with no runtime", () => {
    expect(startPaneResult.safeParse(null).success).toBe(true);
  });

  test("rejects a result without `started`", () => {
    expect(startPaneResult.safeParse({ info: {} }).success).toBe(false);
  });

  test("rejects a `started` that is not a boolean", () => {
    expect(startPaneResult.safeParse({ started: "yes", info: {} }).success).toBe(false);
  });

  test("rejects a result that is not an object", () => {
    expect(startPaneResult.safeParse("started").success).toBe(false);
  });
});

describe("kernel contract: restartPane result", () => {
  test("accepts the runtime's info", () => {
    expect(restartPaneResult.safeParse({ info: { paneId: "p1", running: true } }).success).toBe(
      true,
    );
  });

  test("accepts null, the wire form of a pane with no runtime", () => {
    expect(restartPaneResult.safeParse(null).success).toBe(true);
  });

  test("rejects a result without runtime info", () => {
    expect(restartPaneResult.safeParse({}).success).toBe(false);
  });

  test("rejects a result that is not an object", () => {
    expect(restartPaneResult.safeParse("p1").success).toBe(false);
  });
});
