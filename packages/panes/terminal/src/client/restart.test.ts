import { beforeEach, describe, expect, mock, test } from "bun:test";

const reported: { error: unknown; options: unknown }[] = [];
const states: string[][] = [];
let failure: Error | null = null;

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  clientState: () => ({ activeWorkspaceId: null }),
  shellWorkspaceId: (state: { activeWorkspaceId: string | null }) => state.activeWorkspaceId,
  reportError: (error: unknown, options: unknown) => {
    reported.push({ error, options });
  },
  trpcMutate: () =>
    failure ? Promise.reject(failure) : Promise.resolve({ paneId: "p1", started: true }),
}));

mock.module("./state.ts", () => ({
  setTermState: (paneId: string, state: string) => {
    states.push([paneId, state]);
  },
}));

const { restartTerminal } = await import("./restart.ts");

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  reported.length = 0;
  states.length = 0;
  failure = null;
});

describe("restartTerminal", () => {
  test("returns to exited and reports once when the request fails", async () => {
    const error = new Error("no such pane");
    failure = error;

    restartTerminal("p1");
    await flush();

    expect(states).toEqual([
      ["p1", "starting"],
      ["p1", "exited"],
    ]);
    expect(reported).toEqual([{ error, options: { source: "terminal.restart" } }]);
  });
});
