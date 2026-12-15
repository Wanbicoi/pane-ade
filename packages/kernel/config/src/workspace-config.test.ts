import { describe, expect, test } from "bun:test";
import type { Host, HostWatchOptions, PaneAdeConfig } from "@pane-ade/core";
import type { ConfigLayer } from "@pane-ade/core/config";
import { ConfigService } from "./index.ts";

const base = {
  keymap: { bindings: {} },
  sections: { demo: { from: "global" } },
  configDir: "/etc/pane-ade",
  configPath: "/etc/pane-ade/pane-ade.json",
} as unknown as PaneAdeConfig;

/** A host whose files are a map; `fire` plays a watch event on the watched root. */
function fakeHost(files: Record<string, string>) {
  let watcher: HostWatchOptions | null = null;
  let closed = 0;
  const host = {
    id: "remote",
    fs: {
      readFile: async (path: string) => {
        const text = files[path];
        if (text === undefined) throw Object.assign(new Error("missing"), { code: "ENOENT" });
        return new TextEncoder().encode(text);
      },
      watch: async (_path: string, options: HostWatchOptions) => {
        watcher = options;
        return {
          close: () => {
            closed++;
          },
        };
      },
    },
  } as unknown as Host;
  return {
    host,
    fire: (name: string | null) => watcher?.onChange(name),
    closed: () => closed,
  };
}

/** A reloader that merges each layer's `demo` over the global one, and refuses `bad`. */
function service() {
  const calls: (readonly ConfigLayer[] | undefined)[] = [];
  const pending: (() => Promise<void>)[] = [];
  const config = new ConfigService({
    initial: structuredClone(base),
    scheduleReread: (run) => {
      pending.push(run);
      return () => pending.splice(pending.indexOf(run), 1);
    },
    reload: {
      load: (options) => {
        calls.push(options?.workspaceLayers);
        let demo: Record<string, unknown> = { from: "global" };
        for (const layer of options?.workspaceLayers ?? []) {
          if ("bad" in layer.raw) throw new Error(`global key in ${layer.source}`);
          demo = { ...demo, ...(layer.raw.demo as Record<string, unknown>) };
        }
        return { ...structuredClone(base), sections: { demo } };
      },
    },
  });
  /** Runs the debounced re-read the last watch event scheduled, if any. */
  const flush = async () => {
    for (const run of pending.splice(0)) await run();
  };
  return { config, calls, flush };
}

describe("workspace config", () => {
  test("layers the shared then the local file of the workspace root", async () => {
    const { host } = fakeHost({
      "/ws/pane-ade.json": JSON.stringify({ demo: { from: "shared", shared: true } }),
      "/ws/pane-ade.local.json": JSON.stringify({ demo: { from: "local" } }),
    });
    const { config } = service();
    let pushes = 0;
    config.onConfigChange(() => pushes++);
    await config.setWorkspace({ host, root: "/ws" });
    expect(config.current().sections.demo).toEqual({ from: "local", shared: true });
    expect(pushes).toBe(1);
  });

  test("a root without files runs the global config", async () => {
    const { host } = fakeHost({});
    const { config, calls } = service();
    await config.setWorkspace({ host, root: "/ws" });
    expect(config.current().sections.demo).toEqual({ from: "global" });
    expect(calls.at(-1)).toBeUndefined();
  });

  test("switching away drops the layer and closes the watch", async () => {
    const remote = fakeHost({ "/ws/pane-ade.json": JSON.stringify({ demo: { from: "ws" } }) });
    const { config } = service();
    await config.setWorkspace({ host: remote.host, root: "/ws" });
    await config.setWorkspace(undefined);
    expect(config.current().sections.demo).toEqual({ from: "global" });
    expect(remote.closed()).toBe(1);
  });

  test("a refused workspace file leaves the global config and reports it", async () => {
    const { host } = fakeHost({ "/ws/pane-ade.json": JSON.stringify({ bad: true }) });
    const { config } = service();
    await config.setWorkspace({ host, root: "/ws" });
    expect(config.current().sections.demo).toEqual({ from: "global" });
    expect(config.status().error).toMatch(/\/ws\/pane-ade\.json/);
  });

  test("invalid JSON leaves the global config and reports the file", async () => {
    const { host } = fakeHost({ "/ws/pane-ade.local.json": "{ nope" });
    const { config } = service();
    await config.setWorkspace({ host, root: "/ws" });
    expect(config.current().sections.demo).toEqual({ from: "global" });
    expect(config.status().error).toMatch(/pane-ade\.local\.json/);
  });

  test("an edit to a workspace config file reloads it; other files do not", async () => {
    const files: Record<string, string> = {};
    const remote = fakeHost(files);
    const { config, calls, flush } = service();
    await config.setWorkspace({ host: remote.host, root: "/ws" });
    const before = calls.length;
    remote.fire("README.md");
    await flush();
    expect(calls.length).toBe(before);
    files["/ws/pane-ade.json"] = JSON.stringify({ demo: { from: "edited" } });
    remote.fire("pane-ade.json");
    await flush();
    expect(config.current().sections.demo).toEqual({ from: "edited" });
  });

  test("the last workspace set wins over a slower earlier one", async () => {
    const slow = fakeHost({ "/a/pane-ade.json": JSON.stringify({ demo: { from: "a" } }) });
    const fast = fakeHost({ "/b/pane-ade.json": JSON.stringify({ demo: { from: "b" } }) });
    const { config } = service();
    const first = config.setWorkspace({ host: slow.host, root: "/a" });
    const second = config.setWorkspace({ host: fast.host, root: "/b" });
    await Promise.all([first, second]);
    expect(config.current().sections.demo).toEqual({ from: "b" });
  });
});
