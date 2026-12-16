import { newId, PaneAdeError } from "@pane-ade/core";
import { evalResult, evalRun } from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import { readDevEval } from "../config/dev.ts";
import type { AppRouterDeps } from "../deps.ts";

// Under the CLI's 10 s request limit, so the server's own message reaches the caller.
const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_TIMEOUT_MS = 120_000;

/** Timers the router uses; a test passes its own to drive a timeout by hand. */
export type TimerHandle = ReturnType<typeof setTimeout>;

export interface EvalTimers {
  set(run: () => void, ms: number): TimerHandle;
  clear(handle: TimerHandle): void;
}

export interface EvalDeps {
  config: { sections: Record<string, unknown> };
  broadcast: AppRouterDeps["broadcast"];
  timers?: EvalTimers;
}

const realTimers: EvalTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle),
};

function buildEvalRouter(deps: EvalDeps) {
  const timers = deps.timers ?? realTimers;
  const pending = new Map<string, { settle(outcome: EvalOutcome): void }>();

  return t.router({
    eval: t.router({
      client: t.procedure
        .meta({
          description:
            "Run a script in the open browser tabs with the UI SDK in scope and return its value; the first tab to answer wins, but it runs in every open tab. Needs the server's `dev.eval` switch on. Run a command (palette, shortcuts) this way: `pane-ade eval \"runCommand('<command id>', { ...args })\"`, which runs once per open tab.",
        })
        .input(
          z.object({
            code: z.string().min(1, "must not be empty").meta({
              description:
                "JavaScript run in each browser tab with the UI SDK in scope; its value is returned.",
            }),
            timeoutMs: z
              .number()
              .int()
              .min(1)
              .max(MAX_TIMEOUT_MS)
              .optional()
              .meta({
                description: `How long to wait for a tab to answer, in milliseconds; defaults to ${DEFAULT_TIMEOUT_MS}.`,
              }),
          }),
        )
        .mutation(({ input, signal }) => {
          if (!readDevEval(deps.config.sections)) {
            throw new PaneAdeError('eval is off: set "dev": { "eval": true } in pane-ade.json');
          }
          const id = newId("eval");
          const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
          const call = evalRun.parse({ id, code: input.code });
          return new Promise<unknown>((resolve, reject) => {
            const done = () => {
              pending.delete(id);
              timers.clear(timer);
              signal?.removeEventListener("abort", onAbort);
            };
            const onAbort = () => {
              done();
              reject(new PaneAdeError("the eval call was cancelled"));
            };
            const timer = timers.set(() => {
              done();
              reject(new PaneAdeError(`no open browser tab answered within ${timeoutMs} ms`));
            }, timeoutMs);
            signal?.addEventListener("abort", onAbort, { once: true });
            pending.set(id, {
              settle(outcome) {
                done();
                if (outcome.ok) resolve(outcome.value);
                else reject(outcome.error);
              },
            });
            deps.broadcast("eval.run", call);
          });
        }),
      result: t.procedure
        .meta({
          description:
            "The browser's reply channel for `eval.client`: a tab posts a script's outcome here. Not for callers.",
        })
        .input(evalResult)
        .output(z.void())
        .mutation(({ input }) => {
          const outcome: EvalOutcome = input.ok
            ? { ok: true, value: input.value ?? null }
            : { ok: false, error: new PaneAdeError(input.error ?? "the script failed") };
          pending.get(input.id)?.settle(outcome);
        }),
    }),
  });
}

type EvalOutcome = { ok: true; value: unknown } | { ok: false; error: Error };

type EvalRouter = ReturnType<typeof buildEvalRouter>;

// @unit composition.trpc-eval Run a script in an open browser tab and return its value
// `eval.client` pushes the code to every tab; the first `eval.result` for its id
// answers it. Off unless `dev.eval` is on. A call with no answer times out, and a
// cancelled call (its request aborted) stops waiting and drops its pending entry.
export function createEvalRouter(deps: EvalDeps): EvalRouter {
  return buildEvalRouter(deps);
}
