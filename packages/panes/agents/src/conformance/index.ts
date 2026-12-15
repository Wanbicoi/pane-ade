import type { ConformanceSuite } from "@pane-ade/sdk/server";
import {
  AGENTS_CONTRACT,
  type AgentRecordView,
  type AgentsService,
} from "../shared/contract/index.ts";

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function recordsOf(service: AgentsService, paneId: string): Promise<AgentRecordView[]> {
  return (await service.list()).filter((record) => record.paneId === paneId);
}

interface Changes {
  readonly lists: AgentRecordView[][];
  waitFor(predicate: (lists: AgentRecordView[][]) => boolean, what: string): Promise<void>;
  stop(): void;
}

/**
 * Collects `onChange` payloads and resolves a waiter when one matches. The timer
 * only bounds failure; the success path never waits on a clock.
 */
function watchChanges(service: AgentsService): Changes {
  const lists: AgentRecordView[][] = [];
  const waiters = new Set<() => void>();
  const off = service.onChange((list) => {
    lists.push(list);
    for (const waiter of [...waiters]) waiter();
  });
  return {
    lists,
    waitFor(predicate, what) {
      if (predicate(lists)) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const cleanup = (): void => {
          waiters.delete(check);
          clearTimeout(timer);
        };
        const check = (): void => {
          if (!predicate(lists)) return;
          cleanup();
          resolve();
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`timed out waiting for ${what}`));
        }, 2_000);
        waiters.add(check);
        check();
      });
    },
    stop: off,
  };
}

// @unit agent.conformance-suite Behavioral checks every agents provider must pass
// Runs against the built-in in `bun test` and against a user
// replacement through `pane-ade check-contract agents`.
/** @public Checked by `pane-ade check-contract agents`. */
export const agentsConformance: ConformanceSuite<AgentsService> = {
  contract: AGENTS_CONTRACT,
  checks: [
    {
      name: "implements every method the contract declares",
      async run(service) {
        for (const method of Object.keys(AGENTS_CONTRACT.methods)) {
          if (typeof Reflect.get(service, method) !== "function") {
            throw new Error(`missing method ${method}`);
          }
        }
      },
    },
    {
      name: "a report creates a record keyed by pane and report id",
      async run(service) {
        await service.handleReport("c-pane-1", { state: "working", id: "a", title: "build" });
        const [record] = await recordsOf(service, "c-pane-1");
        expectEqual(
          [record?.id, record?.recordId, record?.state, record?.title],
          ["c-pane-1:a", "a", "working", "build"],
          "record",
        );
        await service.handleReset("c-pane-1");
      },
    },
    {
      name: "a progress value is kept only while working or blocked",
      async run(service) {
        await service.handleReport("c-pane-2", { state: "working", id: "a", progress: 40 });
        expectEqual((await recordsOf(service, "c-pane-2"))[0]?.progress, 40, "working progress");
        await service.handleReport("c-pane-2", { state: "done", id: "a", progress: 100 });
        expectEqual((await recordsOf(service, "c-pane-2"))[0]?.progress, null, "done progress");
        await service.handleReset("c-pane-2");
      },
    },
    {
      name: "subscribers get the full list when a record changes, and not for a repeat",
      async run(service) {
        const changes = watchChanges(service);
        try {
          await service.handleReport("c-pane-3", { state: "working", id: "a", title: "t" });
          await changes.waitFor((lists) => lists.length >= 1, "the first change");
          await service.handleReport("c-pane-3", { state: "working", id: "a", title: "t" });
          await service.handleReport("c-pane-3", { state: "blocked", id: "a", title: "t" });
          await changes.waitFor(
            (lists) =>
              lists
                .at(-1)
                ?.some((record) => record.paneId === "c-pane-3" && record.state === "blocked") ===
              true,
            "the blocked change",
          );
          expectEqual(changes.lists.length, 2, "updates for a repeated report");
        } finally {
          changes.stop();
          await service.handleReset("c-pane-3");
        }
      },
    },
    {
      name: "a clear report removes the named record and its children",
      async run(service) {
        await service.handleReport("c-pane-4", { state: "done", id: "job" });
        await service.handleReport("c-pane-4", { state: "done", id: "job/step" });
        await service.handleReport("c-pane-4", { state: "done", id: "other" });
        await service.handleReport("c-pane-4", { state: "clear", id: "job" });
        const left = (await recordsOf(service, "c-pane-4")).map((record) => record.recordId);
        expectEqual(left, ["other"], "remaining records");
        await service.handleReset("c-pane-4");
      },
    },
    {
      name: "a prompt retires idle, working and blocked records at once and finished ones a prompt later",
      async run(service) {
        await service.handleReport("c-pane-5", { state: "working", id: "run" });
        await service.handleReport("c-pane-5", { state: "idle", id: "wait" });
        await service.handleReport("c-pane-5", { state: "done", id: "kept" });
        await service.handlePrompt("c-pane-5");
        expectEqual(
          (await recordsOf(service, "c-pane-5")).map((record) => record.recordId),
          ["kept"],
          "after the first prompt",
        );
        await service.handlePrompt("c-pane-5");
        expectEqual((await recordsOf(service, "c-pane-5")).length, 0, "after the second prompt");
      },
    },
    {
      name: "an exit drops idle, working and blocked records but keeps finished ones",
      async run(service) {
        await service.handleReport("c-pane-10", { state: "blocked", id: "ask", kind: "question" });
        await service.handleReport("c-pane-10", { state: "idle", id: "wait" });
        await service.handleReport("c-pane-10", { state: "done", id: "kept" });
        await service.handleExit("c-pane-10");
        expectEqual(
          (await recordsOf(service, "c-pane-10")).map((record) => record.recordId),
          ["kept"],
          "after exit",
        );
        await service.handleReset("c-pane-10");
      },
    },
    {
      name: "a reset drops every record of the pane and leaves other panes alone",
      async run(service) {
        await service.handleReport("c-pane-6", { state: "done", id: "a" });
        await service.handleReport("c-pane-7", { state: "done", id: "b" });
        await service.handleReset("c-pane-6");
        expectEqual((await recordsOf(service, "c-pane-6")).length, 0, "reset pane");
        expectEqual((await recordsOf(service, "c-pane-7")).length, 1, "other pane");
        await service.handleReset("c-pane-7");
      },
    },
    {
      name: "list is ordered by pane then record id",
      async run(service) {
        await service.handleReport("c-pane-9", { state: "done", id: "b" });
        await service.handleReport("c-pane-8", { state: "done", id: "z" });
        await service.handleReport("c-pane-9", { state: "done", id: "a" });
        const order = (await service.list())
          .filter((record) => record.paneId === "c-pane-8" || record.paneId === "c-pane-9")
          .map((record) => record.id);
        expectEqual(order, ["c-pane-8:z", "c-pane-9:a", "c-pane-9:b"], "order");
        await service.handleReset("c-pane-8");
        await service.handleReset("c-pane-9");
      },
    },
  ],
};
