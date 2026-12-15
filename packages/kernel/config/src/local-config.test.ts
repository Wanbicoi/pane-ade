import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { PaneAdeConfig } from "@pane-ade/core";

// NOTE: The real watcher (create, replace, debounce) is covered in watch-file.test.ts
// with injected deps. Here only which files the service watches, and what a
// change to each does, is under test, so the watcher is replaced by a recorder.
interface Watch {
  path: string;
  onChange: () => void;
  stopped: boolean;
}

const watches: Watch[] = [];

mock.module("./watch-file.ts", () => ({
  watchLiveFile: (path: string, onChange: () => void) => {
    const watch: Watch = { path, onChange, stopped: false };
    watches.push(watch);
    return () => {
      watch.stopped = true;
    };
  },
}));

const { ConfigService } = await import("./index.ts");

const config = {
  keymap: { bindings: {} },
  sections: {},
  configDir: "/etc/pane-ade",
  configPath: "/etc/pane-ade/pane-ade.json",
} as unknown as PaneAdeConfig;

let loads: number;
let service: InstanceType<typeof ConfigService>;
let pushes: number;

beforeEach(() => {
  watches.length = 0;
  loads = 0;
  pushes = 0;
  service = new ConfigService({
    initial: config,
    reload: {
      load: () => {
        loads += 1;
        return config;
      },
    },
  });
  service.onConfigChange(() => {
    pushes += 1;
  });
  service.start();
});

const watchOf = (path: string): Watch => {
  const found = watches.find((watch) => watch.path === path);
  if (!found) throw new Error(`no watcher on ${path}`);
  return found;
};

describe("watching the local config", () => {
  test("watches the config file and the local config beside it", () => {
    expect(watches.map((watch) => watch.path)).toEqual([
      "/etc/pane-ade/pane-ade.json",
      "/etc/pane-ade/pane-ade.local.json",
    ]);
  });

  test("a change to the local config reloads and pushes", () => {
    watchOf("/etc/pane-ade/pane-ade.local.json").onChange();
    expect(loads).toBe(1);
    expect(pushes).toBe(1);
  });

  test("a change to the config file still reloads and pushes", () => {
    watchOf("/etc/pane-ade/pane-ade.json").onChange();
    expect(loads).toBe(1);
    expect(pushes).toBe(1);
  });

  test("dispose stops both watchers", () => {
    service.dispose();
    expect(watches.map((watch) => watch.stopped)).toEqual([true, true]);
  });
});

describe("config status", () => {
  const configPath = "/etc/pane-ade/pane-ade.json";
  const newestWatch = (): Watch => {
    const found = watches.filter((watch) => watch.path === configPath).at(-1);
    if (!found) throw new Error("no watcher");
    return found;
  };

  test("starts clean", () => {
    expect(service.status().error).toBeNull();
  });

  test("keeps the error of a rejected reload", () => {
    const failing = new ConfigService({
      initial: config,
      reload: {
        load: () => {
          throw new Error("port must be a number");
        },
      },
    });
    failing.start();
    newestWatch().onChange();
    expect(failing.status().error).toBe("port must be a number");
  });

  test("clears the error once a reload succeeds", () => {
    let broken = true;
    const recovering = new ConfigService({
      initial: config,
      reload: {
        load: () => {
          if (broken) throw new Error("bad edit");
          return config;
        },
      },
    });
    recovering.start();
    newestWatch().onChange();
    broken = false;
    newestWatch().onChange();
    expect(recovering.status().error).toBeNull();
  });
});
