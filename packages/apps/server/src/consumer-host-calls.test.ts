import { afterEach, describe, expect, test } from "bun:test";
import type { HostEvent, HostReply } from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/host";
import type { ServiceConsumer } from "@pane-ade/sdk/server";
import { createConsumerHostCalls } from "./kernel-service.ts";

const local = createLocalHost();
const lookup = { get: async () => local };

function consumer(id: string): ServiceConsumer & { end(): void } {
  const handlers = new Set<() => void>();
  return {
    id,
    onEnd: (handler) => {
      handlers.add(handler);
      return () => void handlers.delete(handler);
    },
    end: () => {
      for (const handler of [...handlers]) handler();
    },
  };
}

const spawn = (processId: string, argv: string[]) => ({
  op: "spawn" as const,
  processId,
  command: argv[0] ?? "sh",
  args: argv.slice(1),
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until(done: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}

function pidOf(reply: HostReply): number {
  if (!reply.ok || typeof reply.value !== "object" || reply.value === null) {
    throw new Error("the process did not start");
  }
  const pid = Reflect.get(reply.value, "pid");
  if (typeof pid !== "number") throw new Error("the process has no pid");
  return pid;
}

const started: number[] = [];
afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid);
    } catch {
      // Already stopped, which is what the tests expect.
    }
  }
});

describe("what a pane process started on a host", () => {
  test.skipIf(process.platform === "win32")("is stopped when that pane process ends", async () => {
    const pane = consumer("terminal");
    const calls = createConsumerHostCalls(lookup, pane);
    const pid = pidOf(await calls.hostCall("local", spawn("p1", ["sleep", "30"])));
    started.push(pid);
    expect(alive(pid)).toBe(true);
    pane.end();
    await until(() => !alive(pid), "the process to stop");
  });

  test.skipIf(process.platform === "win32")(
    "is not stopped by another pane process ending",
    async () => {
      const first = consumer("terminal");
      const second = consumer("acp");
      const firstCalls = createConsumerHostCalls(lookup, first);
      const secondCalls = createConsumerHostCalls(lookup, second);
      const mine = pidOf(await firstCalls.hostCall("local", spawn("p1", ["sleep", "30"])));
      const theirs = pidOf(await secondCalls.hostCall("local", spawn("p1", ["sleep", "30"])));
      started.push(mine, theirs);
      second.end();
      await until(() => !alive(theirs), "the second pane's process to stop");
      expect(alive(mine)).toBe(true);
    },
  );

  test.skipIf(process.platform === "win32")(
    "sends its output and end to the pane process that started it only",
    async () => {
      const first = consumer("terminal");
      const second = consumer("acp");
      const firstCalls = createConsumerHostCalls(lookup, first);
      const secondCalls = createConsumerHostCalls(lookup, second);
      const heardFirst: HostEvent[] = [];
      const heardSecond: HostEvent[] = [];
      firstCalls.onHostEvent((event) => heardFirst.push(event));
      secondCalls.onHostEvent((event) => heardSecond.push(event));
      await firstCalls.hostCall("local", spawn("p1", ["sh", "-c", "printf hi"]));
      await until(() => heardFirst.some((event) => event.event === "exit"), "the exit");
      expect(heardFirst.some((event) => event.event === "data")).toBe(true);
      expect(heardSecond).toEqual([]);
    },
  );

  test.skipIf(process.platform === "win32")(
    "a process the pane killed itself is not stopped a second time when it ends",
    async () => {
      const pane = consumer("terminal");
      const calls = createConsumerHostCalls(lookup, pane);
      const heard: HostEvent[] = [];
      calls.onHostEvent((event) => heard.push(event));
      const pid = pidOf(await calls.hostCall("local", spawn("p1", ["sleep", "30"])));
      await calls.hostCall("local", { op: "kill", processId: "p1" });
      await until(() => heard.some((event) => event.event === "exit"), "the exit");
      expect(() => pane.end()).not.toThrow();
      expect(alive(pid)).toBe(false);
      expect(heard.filter((event) => event.event === "exit")).toHaveLength(1);
    },
  );

  test("a host that is not there is an answer with the reason, for each pane process alike", async () => {
    const calls = createConsumerHostCalls({ get: async () => null }, consumer("terminal"));
    expect(await calls.hostCall("ghost", { op: "readdir", path: "/" })).toEqual({
      ok: false,
      message: "host is not available: ghost",
    });
  });
});
