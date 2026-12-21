import { describe, expect, test } from "bun:test";
import type { CommandRunner, CommandSpawnOptions } from "@pane-ade/sdk/server";
import { spawnChild } from "./child.ts";

describe("pane child spawn", () => {
  test("starts the child through the injected runner with an explicit environment", () => {
    const spawns: CommandSpawnOptions[] = [];
    const runner: CommandRunner = {
      run() {
        throw new Error("the supervisor never runs a command to completion");
      },
      spawn(options) {
        spawns.push(options);
        throw new Error("stop before a process exists");
      },
    };

    expect(() =>
      spawnChild({
        id: "notes",
        self: ["/usr/bin/bun", "/cli/pane-ade.ts"],
        serverEntry: "/pane/server.ts",
        dataDir: "/data/notes",
        cwd: "/pane",
        paneDir: "/srv/panes/notes",
        env: { PATH: "/bin", HOME: "/home/user" },
        config: null,
        runner,
        onRequest: () => null,
        onPush: () => {},
        onExit: () => {},
      }),
    ).toThrow("stop before a process exists");

    expect(spawns).toEqual([
      {
        command: "/usr/bin/bun",
        args: ["/cli/pane-ade.ts", "child", "/pane/server.ts", "notes", "/data/notes"],
        cwd: "/pane",
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          PATH: "/bin",
          HOME: "/home/user",
          PANE_ADE_PANE_PACKAGE_ID: "notes",
          PANE_ADE_PANE_DIR: "/srv/panes/notes",
        },
      },
    ]);
  });

  test("a write to a child that has gone closes its peer instead of throwing", async () => {
    const quiet = () => new ReadableStream<Uint8Array>();
    const runner: CommandRunner = {
      run() {
        throw new Error("the supervisor never runs a command to completion");
      },
      spawn() {
        return {
          stdin: {
            write() {
              throw new Error("EPIPE: broken pipe, write");
            },
          },
          stdout: quiet(),
          stderr: quiet(),
          exited: new Promise<number>(() => {}),
        } as never;
      },
    };
    const { peer } = spawnChild({
      id: "notes",
      serverEntry: "/pane/server.ts",
      dataDir: "/data/notes",
      cwd: "/pane",
      env: {},
      config: null,
      runner,
      onRequest: () => null,
      onPush: () => {},
      onExit: () => {},
    });
    await expect(peer.call("ping")).rejects.toThrow("notes is gone: EPIPE: broken pipe, write");
  });
});
