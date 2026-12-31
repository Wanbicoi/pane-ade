import type { ConformanceSuite } from "@pane-ade/sdk/server";
import { TERMINAL_CONTRACT, type TerminalService } from "../shared/contract/index.ts";

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

type Seen =
  | { kind: "started" }
  | { kind: "output"; seq: number; data: string }
  | { kind: "report"; state: string }
  | { kind: "exit"; exitCode: number | null };

function listen(service: TerminalService, paneId: string) {
  const seen: Seen[] = [];
  const waiters = new Set<() => void>();
  const record = (event: Seen): void => {
    seen.push(event);
    for (const waiter of [...waiters]) waiter();
  };
  const offs = [
    service.onStart((e) => {
      if (e.paneId === paneId) record({ kind: "started" });
    }),
    service.onOutput((e) => {
      if (e.paneId === paneId) record({ kind: "output", seq: e.seq, data: e.data });
    }),
    service.onReport((e) => {
      if (e.paneId === paneId) record({ kind: "report", state: e.report.state });
    }),
    service.onExit((e) => {
      if (e.paneId === paneId) record({ kind: "exit", exitCode: e.exitCode });
    }),
  ];
  return {
    seen,
    text: () =>
      seen
        .filter((s): s is Extract<Seen, { kind: "output" }> => s.kind === "output")
        .map((s) => s.data)
        .join(""),
    waitFor(predicate: () => boolean, what: string, timeoutMs = 15_000): Promise<void> {
      if (predicate()) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const cleanup = (): void => {
          waiters.delete(check);
          clearTimeout(timer);
        };
        const check = (): void => {
          if (!predicate()) return;
          cleanup();
          resolve();
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`timed out waiting for ${what}`));
        }, timeoutMs);
        waiters.add(check);
        check();
      });
    },
    stop: () => {
      for (const off of offs) off();
    },
  };
}

const CWD = process.cwd();
// Each child is a JavaScript source run by this program's own runtime. `BUN_BE_BUN=1` runs a
// compiled binary as `bun`, as the loader's `bunCli` does, so the suite needs no `sh` or `cat`
// on any platform.
const script = (source: string, cols = 80, rows = 24) => ({
  argv: [process.execPath, "-e", source],
  env: { BUN_BE_BUN: "1" },
  cwd: CWD,
  cols,
  rows,
});
const ECHO_INPUT = "process.stdin.on('data', (d) => process.stdout.write(d));";

// @unit terminal.conformance-suite Behavioral checks every terminal provider must pass
// Covers the rules dependents lean on: events arrive in emit order across
// streams, output never arrives after the exit that ends it, `seq` is monotonic
// within a session, and a report never overtakes output from an earlier read
// (within one read the order is unspecified). Runs against the built-in in `bun test` and
// against a user replacement through `pane-ade check-contract terminal`.
/** @public Checked by `pane-ade check-contract terminal`. */
export const terminalConformance: ConformanceSuite<TerminalService> = {
  contract: TERMINAL_CONTRACT,
  checks: [
    {
      name: "implements every method the contract declares",
      async run(service) {
        for (const method of Object.keys(TERMINAL_CONTRACT.methods)) {
          if (typeof Reflect.get(service, method) !== "function") {
            throw new Error(`missing method ${method}`);
          }
        }
      },
    },
    {
      name: "a command's output arrives, then its exit",
      async run(service) {
        const events = listen(service, "ct-1");
        try {
          await service.start("ct-1", script('process.stdout.write("hello-conformance\\n")'));
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit");
          if (!events.text().includes("hello-conformance")) throw new Error("output missing");
          const exitAt = events.seen.findIndex((s) => s.kind === "exit");
          expectEqual(events.seen.length - 1, exitAt, "events after the exit");
          expectEqual(events.seen[exitAt], { kind: "exit", exitCode: 0 }, "exit event");
        } finally {
          events.stop();
          await service.forget("ct-1");
        }
      },
    },
    {
      name: "a start is announced before the session's first output",
      async run(service) {
        const events = listen(service, "ct-10");
        try {
          await service.start("ct-10", script('process.stdout.write("first\\n")'));
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit");
          expectEqual(events.seen[0], { kind: "started" }, "first event");
        } finally {
          events.stop();
          await service.forget("ct-10");
        }
      },
    },
    {
      name: "seq starts at 1 and increases within a session",
      async run(service) {
        const events = listen(service, "ct-2");
        try {
          // NOTE: Two input barriers make each line a separate read without sleeping.
          await service.start(
            "ct-2",
            script(
              'process.stdout.write("a\\n"); process.stdin.once("data", () => { process.stdout.write("b\\n"); process.stdin.once("data", () => process.stdout.write("c\\n", () => process.exit(0))); });',
            ),
          );
          await events.waitFor(() => events.text().includes("a\r\n"), "the first line");
          await service.write("ct-2", "1\r");
          await events.waitFor(() => events.text().includes("b\r\n"), "the second line");
          await service.write("ct-2", "2\r");
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit");
          const seqs = events.seen.flatMap((s) => (s.kind === "output" ? [s.seq] : []));
          expectEqual(seqs[0], 1, "first seq");
          for (let i = 1; i < seqs.length; i += 1) {
            if ((seqs[i] ?? 0) <= (seqs[i - 1] ?? 0))
              throw new Error(`seq not increasing: ${seqs}`);
          }
        } finally {
          events.stop();
          await service.forget("ct-2");
        }
      },
    },
    {
      name: "a report never overtakes output from an earlier read, and the exit follows the report",
      async run(service) {
        const events = listen(service, "ct-3");
        try {
          // NOTE: An input barrier puts the report in a later read, without sleeping.
          await service.start(
            "ct-3",
            script(
              'process.stdout.write("before\\n"); process.stdin.once("data", () => process.stdout.write("\\x1b]7501;state=working\\x07", () => process.exit(0)));',
            ),
          );
          await events.waitFor(() => events.text().includes("before"), "the earlier output");
          await service.write("ct-3", "go\r");
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit");
          const reportAt = events.seen.findIndex((s) => s.kind === "report");
          if (reportAt < 0) throw new Error("no report event");
          const before = events.seen.slice(0, reportAt);
          if (!before.some((s) => s.kind === "output" && s.data.includes("before"))) {
            throw new Error("the report overtook output from an earlier read");
          }
          if (events.seen.findIndex((s) => s.kind === "exit") < reportAt) {
            throw new Error("the exit overtook the report");
          }
        } finally {
          events.stop();
          await service.forget("ct-3");
        }
      },
    },
    {
      name: "input written to a running session comes back as output",
      async run(service) {
        const events = listen(service, "ct-4");
        try {
          await service.start("ct-4", script(ECHO_INPUT, 80, 24));
          await service.write("ct-4", "ping-conformance\n");
          await events.waitFor(() => events.text().includes("ping-conformance"), "echoed input");
        } finally {
          events.stop();
          await service.kill("ct-4");
          await service.forget("ct-4");
        }
      },
    },
    {
      name: "a session is running until it exits, and info and list describe it",
      async run(service) {
        const events = listen(service, "ct-5");
        try {
          await service.start("ct-5", script(ECHO_INPUT, 100, 30));
          expectEqual(await service.isRunning("ct-5"), true, "isRunning");
          const info = await service.info("ct-5");
          expectEqual([info?.cols, info?.rows, info?.running], [100, 30, true], "info");
          const listed = (await service.list()).some((session) => session.paneId === "ct-5");
          expectEqual(listed, true, "listed");
          await service.resize("ct-5", 120, 40);
          expectEqual(
            [(await service.info("ct-5"))?.cols, (await service.info("ct-5"))?.rows],
            [120, 40],
            "resized",
          );
          await service.kill("ct-5");
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit after kill");
          expectEqual(await service.isRunning("ct-5"), false, "isRunning after exit");
        } finally {
          events.stop();
          await service.forget("ct-5");
        }
      },
    },
    {
      name: "replay returns the scrollback with the latest seq, and none for an unknown pane",
      async run(service) {
        expectEqual(await service.replay("ct-never"), null, "replay of an unknown pane");
        const events = listen(service, "ct-6");
        try {
          await service.start("ct-6", script(ECHO_INPUT, 80, 24));
          await service.write("ct-6", "replay-me\n");
          await events.waitFor(() => events.text().includes("replay-me"), "output");
          const replay = await service.replay("ct-6");
          if (!replay?.data.includes("replay-me")) throw new Error("replay is missing output");
          const lastSeq = Math.max(
            ...events.seen.flatMap((s) => (s.kind === "output" ? [s.seq] : [])),
          );
          expectEqual(replay.seq, lastSeq, "replay seq");
        } finally {
          events.stop();
          await service.kill("ct-6");
          await service.forget("ct-6");
        }
      },
    },
    {
      name: "restart replaces a running session with a fresh one",
      async run(service) {
        await service.start("ct-7", script(ECHO_INPUT, 80, 24));
        const first = await service.info("ct-7");
        const second = await service.restart("ct-7", script(ECHO_INPUT, 80, 24));
        if (!first?.pid || !second.pid || first.pid === second.pid) {
          throw new Error("restart did not start a new process");
        }
        await service.kill("ct-7");
        await service.forget("ct-7");
      },
    },
    {
      name: "an exited session stays listed with its exit code and scrollback until forgotten",
      async run(service) {
        const events = listen(service, "ct-8");
        try {
          await service.start(
            "ct-8",
            script('process.stdout.write("kept-output\\n", () => process.exit(3))'),
          );
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "exit");
          expectEqual(await service.isRunning("ct-8"), false, "isRunning");
          const info = await service.info("ct-8");
          expectEqual([info?.running, info?.exitCode], [false, 3], "info after exit");
          if (typeof info?.startedAt !== "number") throw new Error("startedAt missing");
          const listed = (await service.list()).find((session) => session.paneId === "ct-8");
          expectEqual(listed?.running, false, "listed as not running");
          if (!(await service.replay("ct-8"))?.data.includes("kept-output")) {
            throw new Error("scrollback was dropped at exit");
          }
          await service.forget("ct-8");
          expectEqual(await service.info("ct-8"), null, "info after forget");
          expectEqual(await service.replay("ct-8"), null, "replay after forget");
        } finally {
          events.stop();
          await service.forget("ct-8");
        }
      },
    },
    {
      name: "start on an exited pane runs a fresh session",
      async run(service) {
        const events = listen(service, "ct-9");
        try {
          await service.start("ct-9", script("process.exit(1)"));
          await events.waitFor(() => events.seen.some((s) => s.kind === "exit"), "first exit");
          const again = await service.start("ct-9", script(ECHO_INPUT, 80, 24));
          expectEqual([again.running, again.exitCode], [true, null], "restarted info");
          expectEqual(await service.isRunning("ct-9"), true, "isRunning");
        } finally {
          events.stop();
          await service.kill("ct-9");
          await service.forget("ct-9");
        }
      },
    },
  ],
};
