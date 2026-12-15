import { describe, expect, test } from "bun:test";
import { createTabDwell } from "./tab-dwell.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("createTabDwell", () => {
  test("opens a tab once the pointer rests on it", async () => {
    const opened: string[] = [];
    const dwell = createTabDwell((key) => opened.push(key), 10);
    dwell.point("a");
    dwell.point("a");
    await wait(30);
    expect(opened).toEqual(["a"]);
  });

  test("moving to another tab or off the strip restarts or cancels the wait", async () => {
    const opened: string[] = [];
    const dwell = createTabDwell((key) => opened.push(key), 20);
    dwell.point("a");
    await wait(10);
    dwell.point("b");
    await wait(10);
    dwell.point(null);
    await wait(40);
    expect(opened).toEqual([]);
  });

  test("clear cancels a pending open", async () => {
    const opened: string[] = [];
    const dwell = createTabDwell((key) => opened.push(key), 10);
    dwell.point("a");
    dwell.clear();
    await wait(30);
    expect(opened).toEqual([]);
  });
});
