import { describe, expect, test } from "bun:test";
import { evalRun } from "@pane-ade/protocol";
import { createEvalRouter, type EvalDeps, type EvalTimers } from "./eval.ts";

type Push = ReturnType<typeof evalRun.parse>;

// A harness whose timers only fire when the test says so, and whose pushes
// the test awaits: no real clock and no sleeps.
function harness(dev: Record<string, unknown> | undefined) {
  const queue: Push[] = [];
  let waiter: ((push: Push) => void) | undefined;
  let armed: (() => void) | undefined;
  const timers: EvalTimers = {
    set(run) {
      armed = run;
      return setTimeout(() => undefined, 0);
    },
    clear(handle) {
      clearTimeout(handle);
      armed = undefined;
    },
  };
  const fire = () => armed?.();
  const deps: EvalDeps = {
    config: { sections: dev === undefined ? {} : { dev } },
    broadcast: (_method, params) => {
      const push = evalRun.parse(params);
      if (waiter) {
        waiter(push);
        waiter = undefined;
      } else queue.push(push);
    },
    timers,
  };
  const nextPush = (): Promise<Push> =>
    queue.length > 0
      ? Promise.resolve(queue.shift() as Push)
      : new Promise((resolve) => {
          waiter = resolve;
        });
  return { caller: createEvalRouter(deps).createCaller({}), nextPush, fire };
}

describe("eval router", () => {
  test("refuses to run while dev.eval is off, and pushes nothing", async () => {
    const { caller } = harness(undefined);
    await expect(caller.eval.client({ code: "return 1" })).rejects.toThrow(/eval is off/);
  });

  test("pushes the script and resolves with the value the browser reports", async () => {
    const { caller, nextPush } = harness({ eval: true });
    const call = caller.eval.client({ code: "return 2 + 2" });
    const push = await nextPush();
    expect(push.code).toBe("return 2 + 2");
    await caller.eval.result({ id: push.id, ok: true, value: 4 });
    expect(await call).toBe(4);
  });

  test("rejects with the message the browser's script threw", async () => {
    const { caller, nextPush } = harness({ eval: true });
    const call = caller.eval.client({ code: "throw new Error('boom')" });
    const push = await nextPush();
    await caller.eval.result({ id: push.id, ok: false, error: "boom" });
    await expect(call).rejects.toThrow("boom");
  });

  test("times out when no browser answers", async () => {
    const { caller, nextPush, fire } = harness({ eval: true });
    const call = caller.eval.client({ code: "return 1", timeoutMs: 5 });
    await nextPush();
    fire();
    await expect(call).rejects.toThrow(/no open browser tab answered within 5 ms/);
  });

  test("ignores an answer for a call that already finished", async () => {
    const { caller } = harness({ eval: true });
    await expect(
      caller.eval.result({ id: "unknown", ok: true, value: 1 }),
    ).resolves.toBeUndefined();
  });
});
