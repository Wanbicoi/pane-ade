import { beforeEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type {
  ClientManifest,
  Picker,
  PickRequest,
  PickSession,
  SearchResult,
} from "@pane-ade/sdk/client";
import { clearNotifications, useNotifications } from "./notifications.ts";
import { createClientRuntime } from "./runtime.ts";
import { workbench } from "./workbench.ts";

const row: SearchResult = { key: "file:/a", kind: "file", title: "a", score: 1, run: () => {} };

function runtimeWith(options: { picker?: Picker; provides?: string[] }): void {
  const manifest: ClientManifest = {
    id: "test",
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    ...(options.provides ? { searchProviders: options.provides.map((kind) => ({ kind })) } : {}),
    activate(ctx) {
      if (options.picker) ctx.registerPicker(options.picker);
    },
  };
  createClientRuntime([manifest]);
}

function recordingPicker(answer: (request: PickRequest) => Promise<SearchResult | null>) {
  const events: string[] = [];
  const picker: Picker = (): PickSession => {
    events.push("begin");
    return {
      pick: async (request) => {
        events.push(`pick ${request.kind}`);
        return answer(request);
      },
      end: () => events.push("end"),
    };
  };
  return { picker, events };
}

beforeEach(() => clearNotifications());

describe("workbench.pick", () => {
  test("hands the request to the registered picker and returns the chosen row", async () => {
    const seen: unknown[] = [];
    const { picker } = recordingPicker((request) => {
      seen.push(request);
      return Promise.resolve(row);
    });
    runtimeWith({ provides: ["file"], picker });
    expect(await workbench.pick({ kind: "file", options: { extensions: [".md"] } })).toBe(row);
    expect(seen).toEqual([{ kind: "file", options: { extensions: [".md"] } }]);
  });

  test("is a session of one: it begins, asks once and ends", async () => {
    const { picker, events } = recordingPicker(() => Promise.resolve(row));
    runtimeWith({ provides: ["file"], picker });
    await workbench.pick({ kind: "file" });
    expect(events).toEqual(["begin", "pick file", "end"]);
  });

  test("returns null when the user gives up", async () => {
    const { picker } = recordingPicker(() => Promise.resolve(null));
    runtimeWith({ provides: ["file"], picker });
    expect(await workbench.pick({ kind: "file" })).toBeNull();
  });

  test("warns and returns null when no pane registered a picker", async () => {
    runtimeWith({ provides: ["file"] });
    expect(await workbench.pick({ kind: "file" })).toBeNull();
    expect(useNotifications.getState().items.map((entry) => entry.message)).toEqual([
      "no pane registered a picker",
    ]);
  });

  test("warns and returns null when no pane provides the kind", async () => {
    const { picker } = recordingPicker(() => Promise.resolve(row));
    runtimeWith({ picker });
    expect(await workbench.pick({ kind: "file" })).toBeNull();
    expect(useNotifications.getState().items.map((entry) => entry.message)).toEqual([
      "no pane provides file results to choose from",
    ]);
  });

  test("reports a picker that throws and returns null", async () => {
    const { picker } = recordingPicker(() => Promise.reject(new Error("boom")));
    runtimeWith({ provides: ["file"], picker });
    expect(await workbench.pick({ kind: "file" })).toBeNull();
    expect(useNotifications.getState().items.map((entry) => entry.message)).toEqual(["boom"]);
  });
});

describe("workbench.pickSession", () => {
  const folder: SearchResult = { ...row, key: "folder:/a", kind: "folder", value: "/a" };

  test("a chain of three picks uses one session, and each can depend on the one before", async () => {
    const { picker, events } = recordingPicker((request) =>
      Promise.resolve({ ...row, kind: request.kind, value: request.kind }),
    );
    runtimeWith({ provides: ["host", "folder", "name"], picker });
    const result = await workbench.pickSession(async (pick) => {
      const host = await pick({ kind: "host" });
      const dir = await pick({ kind: "folder", options: { host: host?.value } });
      const name = await pick({ kind: "name", options: { default: dir?.value } });
      return [host?.value, dir?.value, name?.value];
    });
    expect(result).toEqual(["host", "folder", "name"]);
    expect(events).toEqual(["begin", "pick host", "pick folder", "pick name", "end"]);
  });

  test("a chain that stops early ends the session once", async () => {
    const { picker, events } = recordingPicker((request) =>
      Promise.resolve(request.kind === "host" ? null : folder),
    );
    runtimeWith({ provides: ["host", "folder"], picker });
    const result = await workbench.pickSession(async (pick) => {
      const host = await pick({ kind: "host" });
      if (host === null) return "gave up";
      return (await pick({ kind: "folder" }))?.value;
    });
    expect(result).toBe("gave up");
    expect(events).toEqual(["begin", "pick host", "end"]);
  });

  test("a callback that throws is reported, answers null and still ends the session", async () => {
    const { picker, events } = recordingPicker(() => Promise.resolve(row));
    runtimeWith({ provides: ["file"], picker });
    const result = await workbench.pickSession(async (pick) => {
      await pick({ kind: "file" });
      throw new Error("midway");
    });
    expect(result).toBeNull();
    expect(events).toEqual(["begin", "pick file", "end"]);
    expect(useNotifications.getState().items.map((entry) => entry.message)).toEqual(["midway"]);
  });

  test("a pick of a kind nobody provides answers null and leaves the session open", async () => {
    const { picker, events } = recordingPicker(() => Promise.resolve(row));
    runtimeWith({ provides: ["file"], picker });
    const result = await workbench.pickSession(async (pick) => {
      const missing = await pick({ kind: "nothing" });
      const file = await pick({ kind: "file" });
      return [missing, file];
    });
    expect(result).toEqual([null, row]);
    expect(events).toEqual(["begin", "pick file", "end"]);
  });

  test("does not run the callback when no pane registered a picker", async () => {
    runtimeWith({ provides: ["file"] });
    let ran = false;
    const result = await workbench.pickSession(async () => {
      ran = true;
      return 1;
    });
    expect(result).toBeNull();
    expect(ran).toBe(false);
  });
});
