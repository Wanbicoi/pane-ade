import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_HOST_ID } from "./host.ts";
import { createLocalHost, fallbackShell, treeKillCommand } from "./local-host.ts";

let dir: string;
const host = createLocalHost();

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-host-")));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function until(done: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function codeOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : undefined;
}

describe("local host files", () => {
  test("names itself the local host", () => {
    expect(host.id).toBe(LOCAL_HOST_ID);
  });

  test.skipIf(process.platform === "win32")(
    "lists entries by kind without following a symlink",
    async () => {
      await mkdir(join(dir, "sub"));
      await writeFile(join(dir, "a.txt"), "a");
      await symlink(join(dir, "sub"), join(dir, "link"));
      const entries = await host.fs.readdir(dir);
      const byName = Object.fromEntries(entries.map((entry) => [entry.name, entry]));
      expect(byName.sub).toMatchObject({ isDirectory: true, isFile: false, isSymlink: false });
      expect(byName["a.txt"]).toMatchObject({ isDirectory: false, isFile: true, isSymlink: false });
      expect(byName.link).toMatchObject({ isSymlink: true, isDirectory: false });
    },
  );

  test.skipIf(process.platform === "win32")(
    "stat follows a symlink and lstat does not",
    async () => {
      await mkdir(join(dir, "sub"));
      await symlink(join(dir, "sub"), join(dir, "link"));
      expect(await host.fs.stat(join(dir, "link"))).toMatchObject({
        isDirectory: true,
        isSymlink: false,
      });
      expect(await host.fs.lstat(join(dir, "link"))).toMatchObject({
        isSymlink: true,
        isDirectory: false,
      });
    },
  );

  test.skipIf(process.platform === "win32")(
    "realpath resolves a symlink to its target",
    async () => {
      await writeFile(join(dir, "real.txt"), "x");
      await symlink(join(dir, "real.txt"), join(dir, "alias.txt"));
      expect(await host.fs.realpath(join(dir, "alias.txt"))).toBe(join(dir, "real.txt"));
    },
  );

  test.skipIf(process.platform === "win32")("a backslash in a file name stays in it", async () => {
    await writeFile(join(dir, "a\\b.txt"), "x");
    expect(await host.fs.realpath(join(dir, "a\\b.txt"))).toBe(join(dir, "a\\b.txt"));
  });

  test("writes then reads the same bytes", async () => {
    await host.fs.writeFile(join(dir, "note.txt"), "héllo");
    expect(new TextDecoder().decode(await host.fs.readFile(join(dir, "note.txt")))).toBe("héllo");
  });

  test("serves a file as a blob that reads on demand", async () => {
    await writeFile(join(dir, "clip.bin"), "0123456789");
    const blob = await host.fs.blob(join(dir, "clip.bin"));
    expect(blob.size).toBe(10);
    expect(await blob.slice(2, 5).text()).toBe("234");
  });

  test("a missing path rejects with the ENOENT code", async () => {
    const error = await host.fs.stat(join(dir, "nope")).catch((caught: unknown) => caught);
    expect(codeOf(error)).toBe("ENOENT");
  });
});

describe("local host commands", () => {
  test("returns what a command wrote and its exit code", async () => {
    const result = await host.exec.run(process.execPath, [
      "-e",
      'process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 3',
    ]);
    expect(result).toEqual({ stdout: "out", stderr: "err", exitCode: 3 });
  });

  test("runs in the given directory with the caller's environment added", async () => {
    const result = await host.exec.run(
      process.execPath,
      ["-e", "console.log(process.cwd()); process.stdout.write(process.env.PANE_ADE_TEST)"],
      {
        cwd: dir,
        env: { PANE_ADE_TEST: "yes" },
      },
    );
    expect(result.stdout).toBe(`${dir}\nyes`);
  });

  test("an undefined entry removes a variable from the environment", async () => {
    process.env.PANE_ADE_HOST_TEST_REMOVE = "present";
    try {
      const result = await host.exec.run(
        process.execPath,
        ["-e", 'process.stdout.write(process.env.PANE_ADE_HOST_TEST_REMOVE ?? "gone")'],
        {
          env: { PANE_ADE_HOST_TEST_REMOVE: undefined },
        },
      );
      expect(result.stdout).toBe("gone");
    } finally {
      delete process.env.PANE_ADE_HOST_TEST_REMOVE;
    }
  });

  test("a command stopped by its timeout has no exit code", async () => {
    const result = await host.exec.run(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], {
      timeoutMs: 100,
    });
    expect(result.exitCode).toBeNull();
  });

  test("a missing program rejects with ENOENT", async () => {
    const error = await host.exec
      .run("pane-ade-no-such-program", [])
      .catch((caught: unknown) => caught);
    expect(codeOf(error)).toBe("ENOENT");
  });
});

describe("local host environment and shell", () => {
  test("its shell is the user's, with one fallback when they name none", () => {
    expect(createLocalHost({ environment: { SHELL: "/bin/zsh" } }).shell).toBe("/bin/zsh");
    const fallback = fallbackShell(process.platform, {});
    expect(createLocalHost({ environment: {} }).shell).toBe(fallback);
    expect(createLocalHost({ environment: { SHELL: "" } }).shell).toBe(fallback);
  });

  test("without SHELL, Windows uses PowerShell when found, else ComSpec, else cmd.exe", () => {
    const found = (name: string) => (name === "pwsh" ? "C:\\ps\\pwsh.exe" : null);
    const none = () => null;
    expect(fallbackShell("win32", { ComSpec: "C:\\Windows\\cmd.exe" }, found)).toBe(
      "C:\\ps\\pwsh.exe",
    );
    expect(fallbackShell("win32", { ComSpec: "C:\\Windows\\cmd.exe" }, none)).toBe(
      "C:\\Windows\\cmd.exe",
    );
    expect(fallbackShell("win32", {}, none)).toBe("cmd.exe");
    expect(fallbackShell("linux", { ComSpec: "C:\\Windows\\cmd.exe" }, found)).toBe("/bin/sh");
    expect(fallbackShell("darwin", {}, none)).toBe("/bin/sh");
  });

  test("processes start from the environment it was given, not this process's own", async () => {
    process.env.PANE_ADE_HOST_TEST_OWN = "own";
    try {
      const given = createLocalHost({
        environment: { PATH: process.env.PATH ?? "", PANE_ADE_HOST_TEST_GIVEN: "given" },
      });
      const run = await given.exec.run(process.execPath, [
        "-e",
        'process.stdout.write(`${process.env.PANE_ADE_HOST_TEST_GIVEN}|${process.env.PANE_ADE_HOST_TEST_OWN ?? "absent"}`)',
      ]);
      expect(run.stdout).toBe("given|absent");
    } finally {
      delete process.env.PANE_ADE_HOST_TEST_OWN;
    }
  });
});

describe("killing a process tree", () => {
  test("Windows asks taskkill for the whole tree; elsewhere the process alone is signalled", () => {
    expect(treeKillCommand(42, "win32")).toEqual(["taskkill", "/PID", "42", "/T", "/F"]);
    expect(treeKillCommand(42, "linux")).toBeUndefined();
    expect(treeKillCommand(42, "darwin")).toBeUndefined();
  });

  test.skipIf(process.platform !== "win32")(
    "kill ends the children the process started",
    async () => {
      const script =
        "const c = Bun.spawn([process.execPath, '-e', 'setInterval(() => {}, 1000)']);" +
        "console.log('child ' + c.pid); setInterval(() => {}, 1000);";
      let output = "";
      const exited = Promise.withResolvers<void>();
      const childLine = Promise.withResolvers<number>();
      const proc = await createLocalHost().exec.spawn({
        command: process.execPath,
        args: ["-e", script],
        onData: (bytes) => {
          output += new TextDecoder().decode(bytes);
          const line = /child (\d+)/.exec(output);
          if (line) childLine.resolve(Number(line[1]));
        },
        onExit: () => exited.resolve(),
      });
      const childPid = await childLine.promise;
      expect(childPid).toBeGreaterThan(0);
      proc.kill();
      await exited.promise;
      await until(() => !isAlive(childPid), "the child to end");
    },
  );
});
