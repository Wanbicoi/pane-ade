import { describe, expect, test } from "bun:test";
import { type KernelService, type Pane, PaneAdeError } from "@pane-ade/sdk";
import type { TerminalService, TerminalStartOptions } from "../shared/contract/index.ts";
import { terminalPaneRuntime } from "./runtime.ts";

type WorkspaceInfo = NonNullable<Awaited<ReturnType<KernelService["getWorkspace"]>>>;

const WORKSPACE: WorkspaceInfo = {
  id: "w1",
  name: "w",
  host: "local",
  icon: "folder-open",
  path: "/work",
  createdAt: 0,
  updatedAt: 0,
};

function pane(config: Record<string, unknown> = {}): Pane {
  return {
    id: "p1",
    surfaceId: WORKSPACE.id,
    type: "terminal",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

interface FakeTerminals {
  starts: TerminalStartOptions[];
  restarts: TerminalStartOptions[];
  service: TerminalService;
}

function terminals(): FakeTerminals {
  const starts: TerminalStartOptions[] = [];
  const restarts: TerminalStartOptions[] = [];
  const info = {
    paneId: "p1",
    running: true,
    pid: 1,
    cwd: "/work",
    argv: [],
    cols: 80,
    rows: 24,
    startedAt: 0,
    exitCode: null,
  };
  const service = {
    info: async () => null,
    replay: async () => null,
    start: async (_paneId: string, opts: TerminalStartOptions) => {
      starts.push(opts);
      return info;
    },
    restart: async (_paneId: string, opts: TerminalStartOptions) => {
      restarts.push(opts);
      return info;
    },
  } as unknown as TerminalService;
  return { starts, restarts, service };
}

const kernel = (workspace: WorkspaceInfo | null) => ({
  getWorkspace: async (id: string) => (workspace && id === workspace.id ? workspace : null),
});

describe("terminal pane runtime", () => {
  test("start runs in the workspace root when the pane has no cwd", async () => {
    const fake = terminals();
    const runtime = terminalPaneRuntime(fake.service, kernel(WORKSPACE));
    await runtime.start?.(pane(), { cols: 80, rows: 24 });
    expect(fake.starts.map((opts) => opts.cwd)).toEqual(["/work"]);
  });

  test("a relative pane cwd is resolved against the workspace root", async () => {
    const fake = terminals();
    const runtime = terminalPaneRuntime(fake.service, kernel(WORKSPACE));
    await runtime.start?.(pane({ cwd: "packages/app" }), { cols: 80, rows: 24 });
    await runtime.restart?.(pane({ cwd: "/elsewhere" }));
    expect(fake.starts.map((opts) => opts.cwd)).toEqual(["/work/packages/app"]);
    expect(fake.restarts.map((opts) => opts.cwd)).toEqual(["/elsewhere"]);
  });

  test("a pane whose workspace is gone is an error, not a start somewhere else", async () => {
    const fake = terminals();
    const runtime = terminalPaneRuntime(fake.service, kernel(null));
    await expect(runtime.start?.(pane(), { cols: 80, rows: 24 })).rejects.toBeInstanceOf(
      PaneAdeError,
    );
    expect(fake.starts).toEqual([]);
  });
});
