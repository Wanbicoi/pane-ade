import { addLogSink, type LogEntry } from "@pane-ade/core/logger";

/**
 * Poll `condition` until it holds, so a test waits for an observable outcome
 * instead of sleeping for a guessed duration. Each turn yields to I/O with
 * `setImmediate`; the deadline only bounds failure, it never paces success.
 *
 * @public
 */
export async function until(
  condition: () => boolean | Promise<boolean>,
  what: string,
  timeoutMs = 8000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  throw new Error(`timed out waiting for ${what}`);
}

interface CapturedLog {
  entries(): readonly LogEntry[];
}

// NOTE: One sink for the whole test process, added on the first call: each `captureLog` only notes
// how many lines there were, so a test never adds a sink of its own or has one to remove.
const logged: LogEntry[] = [];
let listening = false;

/**
 * Record every line that is logged from now on, at the levels in force (`info` and above
 * unless the test changed them). A capture sees only the lines logged after it was made.
 *
 * @public
 */
export function captureLog(): CapturedLog {
  if (!listening) {
    addLogSink((entry) => logged.push(entry));
    listening = true;
  }
  const from = logged.length;
  return { entries: () => logged.slice(from) };
}
