import { describe, expect, test } from "bun:test";
import type { OscReport } from "@pane-ade/contracts/terminal";
import { followTerminalSignals } from "./terminal-signals.ts";

type ReportHandler = (event: { paneId: string; report: OscReport }) => void;

function fakeSource() {
  const report = new Set<ReportHandler>();
  return {
    onReport: (handler: ReportHandler) => {
      report.add(handler);
      return () => report.delete(handler);
    },
    onPrompt: () => () => {},
    onReset: () => () => {},
    onExit: () => () => {},
    emitReport: (paneId: string, r: OscReport) => {
      for (const handler of report) handler({ paneId, report: r });
    },
  };
}

function fakeSink(handleReport: (paneId: string, report: OscReport) => Promise<void>) {
  return {
    handleReport,
    handlePrompt: async () => {},
    handleReset: async () => {},
    handleExit: async () => {},
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("followTerminalSignals", () => {
  test("applies reports in PTY order", async () => {
    const seen: string[] = [];
    const source = fakeSource();
    followTerminalSignals(
      source,
      fakeSink(async (_paneId, report) => {
        seen.push(report.state);
      }),
      () => {},
    );

    source.emitReport("p1", { state: "working" });
    source.emitReport("p1", { state: "done" });
    await flush();

    expect(seen).toEqual(["working", "done"]);
  });

  test("a rejected task does not block the next one", async () => {
    const seen: string[] = [];
    const source = fakeSource();
    followTerminalSignals(
      source,
      fakeSink(async (_paneId, report) => {
        if (report.state === "blocked") throw new Error("boom");
        seen.push(report.state);
      }),
      () => {},
    );

    source.emitReport("p1", { state: "blocked" });
    source.emitReport("p1", { state: "done" });
    await flush();

    expect(seen).toEqual(["done"]);
  });

  test("unsubscribe stops delivery", async () => {
    const seen: string[] = [];
    const source = fakeSource();
    const off = followTerminalSignals(
      source,
      fakeSink(async (_paneId, report) => {
        seen.push(report.state);
      }),
      () => {},
    );
    off();
    source.emitReport("p1", { state: "working" });
    await flush();
    expect(seen).toEqual([]);
  });
});
