import { errorMessage } from "@pane-ade/core";
import { type EvalResult, kernelPushes } from "@pane-ade/protocol";
import * as ui from "./index.ts";
import { reportError } from "./notifications.ts";
import type { PushClient } from "./push.ts";
import { trpcMutate } from "./trpc.ts";

type Script = (...args: unknown[]) => Promise<unknown>;

// The constructor of async functions: a script is a function body that may `await`.
const AsyncFunction: new (...args: string[]) => Script = Object.getPrototypeOf(
  async () => undefined,
).constructor;

// @unit ui.eval-run Run one pushed script with the UI SDK in scope
// Each export of `@pane-ade/ui` becomes a parameter of the same name, so the
// script calls `workbench.open(...)` with no import. The script's `return` is its value.
async function runScript(code: string): Promise<unknown> {
  const sdk = Object.entries(ui);
  const script = new AsyncFunction(...sdk.map(([name]) => name), code);
  return script(...sdk.map(([, value]) => value));
}

// @unit ui.eval-value Make a script's value JSON, as the wire needs it
// A value JSON cannot hold (a cycle, a function) makes the whole reply fail,
// so the caller gets the reason instead of a silent timeout.
function toJson(value: unknown): unknown {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

// @unit ui.eval-answer Run one pushed script and send its reply on `eval.result`
// The reply names the push's id, so the server resolves the right call. A script's
// error is the reply itself; a failed send rejects and the caller reports it.
async function answer(id: string, code: string): Promise<void> {
  let reply: EvalResult;
  try {
    // @call ui.eval-run Run the script with the SDK in scope
    const value = await runScript(code);
    // @call ui.eval-value Make the value JSON
    reply = { id, ok: true, value: toJson(value) };
  } catch (error) {
    reply = { id, ok: false, error: errorMessage(error) };
  }
  await trpcMutate("eval.result", reply);
}

// @unit ui.eval-client Answer each `eval.run` push with the script's value or its error
// Lifetime: the listener lives until the returned function runs; the shell calls it on unmount.
// Failure: a script's error travels back as the reply; a failed send is reported with
// `reportError`, and the server's call then times out.
export function startEvalRunner(push: PushClient): () => void {
  return push.on("eval.run", kernelPushes["eval.run"], ({ id, code }) => {
    // @call ui.eval-answer Answer one push
    void answer(id, code).catch((cause: unknown) => reportError(cause, { source: "eval" }));
  });
}
