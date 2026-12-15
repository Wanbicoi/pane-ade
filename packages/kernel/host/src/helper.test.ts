import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostProcessExit } from "@pane-ade/core";
import { connectHelper } from "./connect.ts";
import { HELPER_PROTOCOL } from "./lines.ts";

const HELPER = join(import.meta.dir, "helper-main.ts");
/** A helper run from source is given the id a build would compile in. */
const BUILD = "0123456789abcdef";
const RUN_HELPER = ["env", `PANE_ADE_HELPER_ID=${BUILD}`, process.execPath, HELPER];
const connections: Array<{ dispose(): void }> = [];

afterEach(() => {
  for (const connection of connections.splice(0)) connection.dispose();
});

/** Whether a process with this id is alive on this machine (signal 0 only asks). */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function helper() {
  const connection = await connectHelper("far", RUN_HELPER, { helperId: BUILD });
  connections.push(connection);
  return connection;
}

/** A helper started with this environment, as `ssh` would give it, and the warnings it caused. */
async function helperStartedWith(environment: Record<string, string>) {
  const warnings: string[] = [];
  const command = [
    "env",
    `PANE_ADE_HELPER_ID=${BUILD}`,
    ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
    process.execPath,
    HELPER,
  ];
  const connection = await connectHelper("far", command, {
    helperId: BUILD,
    warn: (message) => warnings.push(message),
  });
  connections.push(connection);
  return { ...connection, warnings };
}

describe.skipIf(process.platform === "win32")("a helper that carries a ripgrep", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  /** A helper whose program unpacks (or fails to unpack) a ripgrep, as `host-entry.ts` makes one. */
  async function carrying(unpack: string) {
    const warnings: string[] = [];
    const dir = await mkdtemp(join(tmpdir(), "pane-ade-helper-rg-"));
    dirs.push(dir);
    const script = join(dir, "carrying.ts");
    await writeFile(
      script,
      `import { main } from ${JSON.stringify(HELPER)}; await main({ unpackRipgrep: ${unpack} }); process.exit(0);`,
    );
    const connection = await connectHelper(
      "far",
      ["env", `PANE_ADE_HELPER_ID=${BUILD}`, process.execPath, script],
      { helperId: BUILD, warn: (message) => warnings.push(message) },
    );
    connections.push(connection);
    return { ...connection, warnings: warnings.filter((message) => message.includes("ripgrep")) };
  }

  test("serves the path of the ripgrep it unpacked as its host's, and warns of nothing", async () => {
    const { host, warnings } = await carrying(`async () => "/cache/bin/rg-abc"`);
    expect(host.ripgrep).toBe("/cache/bin/rg-abc");
    expect(warnings).toEqual([]);
  });

  test("a ripgrep it could not unpack is told to the connection, and the host has none", async () => {
    const { host, warnings } = await carrying(`async () => { throw new Error("disk full"); }`);
    expect(host.ripgrep).toBeNull();
    expect(warnings).toEqual([
      expect.stringMatching(/host far could not unpack its ripgrep.*disk full/),
    ]);
  });

  test("a helper that carries none has none, and does not warn", async () => {
    const { host, warnings } = await helperStartedWith({});
    expect(host.ripgrep).toBeNull();
    expect(warnings.filter((message) => message.includes("ripgrep"))).toEqual([]);
  });
});

describe.skipIf(process.platform === "win32")("a helper process", () => {
  test("says hello with its build id and the home it serves", async () => {
    const { hello } = await helper();
    expect(hello).toMatchObject({ protocol: HELPER_PROTOCOL, id: BUILD });
    expect(hello.home.length).toBeGreaterThan(0);
  });

  test("starts every process from the user's login environment and says which shell that is", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-helper-home-")));
    try {
      await writeFile(join(home, ".profile"), "export PANE_ADE_FROM_PROFILE=yes\n");
      const { host, hello, warnings } = await helperStartedWith({ HOME: home, SHELL: "/bin/sh" });
      expect(hello.environment).toEqual({ captured: true });
      expect(warnings).toEqual([]);
      expect(host.shell).toBe("/bin/sh");
      const run = await host.exec.run("sh", ["-c", 'printf %s "$PANE_ADE_FROM_PROFILE"']);
      expect(run.stdout).toBe("yes");
      let out = "";
      const decoder = new TextDecoder();
      const ended = new Promise<void>((resolve) => {
        void host.exec
          .spawn({
            command: "sh",
            args: ["-c", 'printf %s "$PANE_ADE_FROM_PROFILE"'],
            onData: (bytes) => {
              out += decoder.decode(bytes, { stream: true });
            },
            onExit: () => resolve(),
          })
          .catch(() => resolve());
      });
      await ended;
      expect(out).toBe("yes");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("a login environment it cannot get is said in the hello and warned about, and the host still works", async () => {
    const { host, hello, warnings } = await helperStartedWith({ SHELL: "/no/such/shell" });
    expect(hello.environment.captured).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("host far");
    expect(warnings[0]).toContain("/no/such/shell");
    expect((await host.exec.run("sh", ["-c", "printf still-works"])).stdout).toBe("still-works");
    expect(host.shell).toBe("/no/such/shell");
  });

  test("serves files and commands across a real process boundary", async () => {
    const { host } = await helper();
    const dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-helper-")));
    try {
      await writeFile(join(dir, "a.txt"), "from the helper");
      expect(new TextDecoder().decode(await host.fs.readFile(join(dir, "a.txt")))).toBe(
        "from the helper",
      );
      expect((await host.fs.readdir(dir)).map((entry) => entry.name)).toEqual(["a.txt"]);
      expect(await host.exec.run("sh", ["-c", "printf ok; exit 2"])).toEqual({
        stdout: "ok",
        stderr: "",
        exitCode: 2,
      });
      const error = await host.fs.stat(join(dir, "gone")).catch((caught: unknown) => caught);
      expect(error && typeof error === "object" && "code" in error ? error.code : null).toBe(
        "ENOENT",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("streams a terminal process: output, input, resize and exit", async () => {
    const { host } = await helper();
    let out = "";
    const ended: { exit: HostProcessExit | null } = { exit: null };
    const decoder = new TextDecoder();
    const process_ = await host.exec.spawn({
      command: "sh",
      args: ["-c", "stty size; read line; printf 'got:%s' \"$line\""],
      pty: { cols: 90, rows: 20 },
      onData: (bytes) => {
        out += decoder.decode(bytes, { stream: true });
      },
      onExit: (result) => {
        ended.exit = result;
      },
    });
    const deadline = Date.now() + 5000;
    while (!out.includes("20 90") && Date.now() < deadline) await Bun.sleep(10);
    expect(out).toContain("20 90");
    process_.write("hello\n");
    while (ended.exit === null && Date.now() < deadline) await Bun.sleep(10);
    expect(out).toContain("got:hello");
    expect(ended.exit).toEqual({ code: 0, signal: null });
  });

  test("a call made while another is slow still gets its own reply", async () => {
    const { host } = await helper();
    const slow = host.exec.run("sh", ["-c", "sleep 0.4; printf slow"]);
    const fast = await host.exec.run("sh", ["-c", "printf fast"]);
    expect(fast.stdout).toBe("fast");
    expect((await slow).stdout).toBe("slow");
  });

  test("ending the connection stops the processes it started", async () => {
    const connection = await helper();
    let said = "";
    const decoder = new TextDecoder();
    // NOTE: The shell prints its own id, then becomes `sleep`, so the id is the process to watch.
    await connection.host.exec.spawn({
      command: "sh",
      args: ["-c", "echo $$; exec sleep 30"],
      onData: (bytes) => {
        said += decoder.decode(bytes, { stream: true });
      },
    });
    const deadline = Date.now() + 5000;
    while (!said.includes("\n") && Date.now() < deadline) await Bun.sleep(10);
    const pid = Number(said.trim());
    expect(Number.isInteger(pid) && pid > 0).toBe(true);
    expect(isRunning(pid)).toBe(true);

    connection.dispose();
    await connection.closed;
    while (isRunning(pid) && Date.now() < deadline) await Bun.sleep(20);
    expect(isRunning(pid)).toBe(false);
  });

  test("ending the connection also stops a command that was still running to completion", async () => {
    const connection = await helper();
    const dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-helper-run-")));
    try {
      const marker = join(dir, "pid");
      const waiting = connection.host.exec
        .run("sh", ["-c", `echo $$ > ${marker}; exec sleep 30`])
        .catch(() => undefined);
      const deadline = Date.now() + 5000;
      while (!(await Bun.file(marker).exists()) && Date.now() < deadline) await Bun.sleep(10);
      await Bun.sleep(50);
      const pid = Number((await Bun.file(marker).text()).trim());
      expect(isRunning(pid)).toBe(true);

      connection.dispose();
      await waiting;
      while (isRunning(pid) && Date.now() < deadline) await Bun.sleep(20);
      expect(isRunning(pid)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a command still running when the connection ends is reported as stopped, not left waiting", async () => {
    const connection = await helper();
    const waiting = connection.host.exec.run("sleep", ["30"]).catch(() => ({ exitCode: null }));
    await Bun.sleep(100);
    connection.dispose();
    expect((await waiting).exitCode).toBeNull();
  });
});

describe.skipIf(process.platform === "win32")("reaching a helper that does not answer", () => {
  test("a command that is not a helper fails with its own error output", async () => {
    await expect(
      connectHelper("far", ["sh", "-c", "echo 'Permission denied (publickey).' >&2; exit 255"], {
        helperId: BUILD,
      }),
    ).rejects.toThrow("could not reach host far: Permission denied (publickey).");
  });

  test("a command that stays silent is given up on", async () => {
    await expect(
      connectHelper("far", ["sleep", "30"], { helperId: BUILD, helloTimeoutMs: 300 }),
    ).rejects.toThrow("could not reach host far");
  });

  test("a command that does not exist fails to start", async () => {
    await expect(
      connectHelper("far", ["pane-ade-no-such-program"], { helperId: BUILD }),
    ).rejects.toThrow();
  });
});
