import { beforeEach, describe, expect, mock, test } from "bun:test";

const picks: unknown[] = [];
const opened: unknown[] = [];
let chosen: { value: unknown } | null = null;

mock.module("./workbench.ts", () => ({
  workbench: {
    pick: (request: unknown) => {
      picks.push(request);
      return Promise.resolve(chosen);
    },
    open: (request: unknown) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    },
  },
}));

const { openPickedFile } = await import("./pick-file.ts");

beforeEach(() => {
  picks.length = 0;
  opened.length = 0;
  chosen = { value: "/w/chosen.ts" };
});

describe("openPickedFile", () => {
  test("opens the chosen file in a new pane of the given type", async () => {
    await openPickedFile("editor");
    expect(picks).toEqual([{ kind: "file" }]);
    expect(opened).toEqual([
      {
        target: { kind: "pane", type: "editor", config: { path: "/w/chosen.ts" } },
        duplicate: true,
      },
    ]);
  });

  test("narrows the choice by extension", async () => {
    await openPickedFile("markdown", [".md"]);
    expect(picks).toEqual([{ kind: "file", options: { extensions: [".md"] } }]);
  });

  test("opens nothing when the user gives up", async () => {
    chosen = null;
    await openPickedFile("editor");
    expect(opened).toEqual([]);
  });
});
