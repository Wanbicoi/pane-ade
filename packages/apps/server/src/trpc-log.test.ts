import { describe, expect, spyOn, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { logTrpcError, type TrpcFailure } from "./trpc-log.ts";

interface Entry {
  level: "warn" | "error";
  message: string;
  error: unknown;
}

function collect() {
  const entries: Entry[] = [];
  return {
    entries,
    sink: (level: "warn" | "error", message: string, error: unknown) => {
      entries.push({ level, message, error });
    },
  };
}

function failure(overrides: Partial<TrpcFailure> = {}): TrpcFailure {
  return {
    message: "no active workspace",
    code: "INTERNAL_SERVER_ERROR",
    data: { httpStatus: 500 },
    ...overrides,
  };
}

describe("logTrpcError", () => {
  test("logs an PaneAdeError at warn with path, code and status", () => {
    const { entries, sink } = collect();
    const error = failure({ cause: new PaneAdeError("no active workspace") });

    logTrpcError(error, { path: "pane.create", type: "mutation" }, sink);

    expect(entries).toEqual([
      {
        level: "warn",
        message: "pane.create mutation INTERNAL_SERVER_ERROR 500: no active workspace",
        error,
      },
    ]);
  });

  test("logs an unexpected throw at error", () => {
    const { entries, sink } = collect();
    const error = failure({ message: "boom", cause: new Error("boom") });

    logTrpcError(error, { path: "workspace.create", type: "mutation" }, sink);

    expect(entries[0]?.level).toBe("error");
  });

  test("keeps the cause chain in the message", () => {
    const { entries, sink } = collect();
    const error = failure({
      message: "request failed",
      cause: new Error("request failed", { cause: new Error("socket closed") }),
    });

    logTrpcError(error, { path: "pane.split" }, sink);

    expect(entries[0]?.message).toContain("request failed: socket closed");
  });
});

describe("logTrpcError default sink", () => {
  test("uses the warn sink for an PaneAdeError", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    logTrpcError(failure({ cause: new PaneAdeError("expected") }), { path: "pane.close" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
