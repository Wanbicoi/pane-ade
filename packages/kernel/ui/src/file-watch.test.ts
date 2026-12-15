import { describe, expect, test } from "bun:test";
import { watchFile } from "./file-watch.ts";
import { createPushClient } from "./push.ts";

function setup() {
  const push = createPushClient();
  const sent: Array<{ paneId: string; workspaceId: string; paths: string[] }> = [];
  const trpc = {
    send: (_path: string, input: { paneId: string; workspaceId: string; paths: string[] }) =>
      void sent.push(input),
  };
  const calls: number[] = [];
  const stop = watchFile({ push, trpc } as never, "p1", "w1", "/tmp/a.md", () => calls.push(1));
  const receive = (method: string, params: unknown) =>
    push.receive(JSON.stringify({ method, params }));
  return { sent, calls, stop, receive };
}

describe("watchFile", () => {
  test("publishes the file, then reacts only to its own changes", () => {
    const h = setup();
    expect(h.sent).toEqual([{ paneId: "p1", workspaceId: "w1", paths: ["/tmp/a.md"] }]);
    h.receive("file.changed", { workspaceId: "w1", paths: ["/tmp/other.md"] });
    expect(h.calls).toEqual([]);
    h.receive("file.changed", { workspaceId: "w1", paths: ["/tmp/a.md"] });
    expect(h.calls).toEqual([1]);
  });

  test("a pane that shows two files hears a change of either", () => {
    const push = createPushClient();
    const sent: string[][] = [];
    const trpc = {
      send: (_path: string, input: { paths: string[] }) => void sent.push(input.paths),
    };
    const calls: number[] = [];
    watchFile({ push, trpc } as never, "p1", "w1", ["/a.md", "/b.md"], () => calls.push(1));
    const receive = (paths: string[]) =>
      push.receive(
        JSON.stringify({ method: "file.changed", params: { workspaceId: "w1", paths } }),
      );

    expect(sent).toEqual([["/a.md", "/b.md"]]);
    receive(["/b.md"]);
    receive(["/other.md"]);
    expect(calls).toEqual([1]);
  });

  test("ignores the same path changed in another workspace's host", () => {
    const h = setup();
    h.receive("file.changed", { workspaceId: "w2", paths: ["/tmp/a.md"] });
    expect(h.calls).toEqual([]);
  });

  test("a reconnect republishes the watch and asks the pane to catch up", () => {
    const h = setup();
    h.receive("state.snapshot", {});
    expect(h.sent.at(-1)).toEqual({ paneId: "p1", workspaceId: "w1", paths: ["/tmp/a.md"] });
    expect(h.calls).toEqual([1]);
  });

  test("stop unsubscribes and clears the server's watch", () => {
    const h = setup();
    h.stop();
    expect(h.sent.at(-1)).toEqual({ paneId: "p1", workspaceId: "w1", paths: [] });
    h.receive("file.changed", { workspaceId: "w1", paths: ["/tmp/a.md"] });
    expect(h.calls).toEqual([]);
  });
});
