import { describe, expect, test } from "bun:test";
import { AgentService } from "./service.ts";
import { openAgentStorage } from "./storage.ts";

// @unit agent.clock Stamp records with the injected clock
describe("AgentService clock", () => {
  test("keeps first-seen and advances last-seen from the clock", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      let now = 1_000;
      const service = new AgentService(db, () => now);
      await service.handleReport("p1", { state: "working", id: "r1", app: "claude" });
      const [first] = await service.list();
      expect(first?.firstSeenAt).toBe(1_000);
      expect(first?.lastSeenAt).toBe(1_000);

      now = 2_000;
      await service.handleReport("p1", {
        state: "working",
        id: "r1",
        app: "claude",
        progress: 50,
      });
      const [second] = await service.list();
      expect(second?.firstSeenAt).toBe(1_000);
      expect(second?.lastSeenAt).toBe(2_000);
    } finally {
      await db.destroy();
    }
  });
});

describe("AgentService trace", () => {
  test("a report, a reset and a late report leave a line each, with the ids", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      const lines: [string, Record<string, unknown>][] = [];
      const service = new AgentService(db, Date.now, (message, fields) =>
        lines.push([message, fields]),
      );
      await service.handleReport("p1", { state: "blocked", id: "r1", kind: "permission" });
      await service.handleReset("p1");
      await service.handleReport("p1", { state: "done", id: "r1" });
      expect(lines).toEqual([
        ["agents.report", { paneId: "p1", recordId: "r1", state: "blocked", paneKnown: false }],
        ["agents.reset", { paneId: "p1", records: 1 }],
        ["agents.report", { paneId: "p1", recordId: "r1", state: "done", paneKnown: false }],
      ]);
    } finally {
      await db.destroy();
    }
  });
});

// @unit agent.retire-test Retire records when their command ends
describe("AgentService prompt retirement", () => {
  const idsAfter = async (service: AgentService): Promise<string[]> =>
    (await service.list()).map((record) => record.recordId ?? "");

  test("a prompt drops idle at once and finished records one prompt later", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      const service = new AgentService(db);
      await service.handleReport("p1", { state: "idle", id: "i" });
      await service.handleReport("p1", { state: "working", id: "w" });
      await service.handleReport("p1", { state: "done", id: "d" });
      await service.handleReport("p1", { state: "error", id: "e" });

      await service.handlePrompt("p1");
      expect(await idsAfter(service)).toEqual(["d", "e"]);

      await service.handlePrompt("p1");
      expect(await idsAfter(service)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a new report starts a finished record's life over", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      const service = new AgentService(db);
      await service.handleReport("p1", { state: "done", id: "d" });
      await service.handlePrompt("p1");
      await service.handleReport("p1", { state: "done", id: "d", msg: "again" });
      await service.handlePrompt("p1");
      expect(await idsAfter(service)).toEqual(["d"]);
    } finally {
      await db.destroy();
    }
  });

  test("an exit drops idle but keeps finished records", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      const service = new AgentService(db);
      await service.handleReport("p1", { state: "idle", id: "i" });
      await service.handleReport("p1", { state: "done", id: "d" });
      await service.handleExit("p1");
      expect(await idsAfter(service)).toEqual(["d"]);
    } finally {
      await db.destroy();
    }
  });

  test("a restart drops every persisted record, finished ones included", async () => {
    const db = await openAgentStorage(":memory:");
    try {
      const before = new AgentService(db);
      await before.handleReport("p1", { state: "idle", id: "i" });
      await before.handleReport("p1", { state: "working", id: "w" });
      await before.handleReport("p1", { state: "blocked", id: "b" });
      await before.handleReport("p1", { state: "done", id: "d" });

      const after = new AgentService(db);
      await after.init();
      expect(await idsAfter(after)).toEqual([]);

      const reloaded = new AgentService(db);
      await reloaded.init();
      expect(await idsAfter(reloaded)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
