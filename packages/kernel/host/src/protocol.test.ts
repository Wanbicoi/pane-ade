import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRemoteHost,
  type Host,
  type HostCall,
  type HostCaller,
  hostCallSchema,
  hostReplySchema,
  serveHostCall,
} from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";

let dir: string;
const served = createLocalHost();
const calls: HostCall[] = [];

/** Every call and reply goes through JSON text, as it would over a pipe. */
const overTheWire: HostCaller = async (call) => {
  calls.push(call);
  const received = hostCallSchema.parse(JSON.parse(JSON.stringify(call)));
  const reply = await serveHostCall(served, received);
  return hostReplySchema.parse(JSON.parse(JSON.stringify(reply)));
};

let remote: Host;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-host-protocol-")));
  calls.length = 0;
  remote = await createRemoteHost("far", overTheWire);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function codeOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : undefined;
}

describe("a host over the wire", () => {
  test("names itself and reports the served host's home and shell", () => {
    expect(remote.id).toBe("far");
    expect(remote.home).toBe(served.home);
    expect(remote.shell).toBe(served.shell);
  });

  test("asks the served host for its helper's path, which is none on this machine's host", async () => {
    expect(remote.helper).toBeNull();
    const sent: Host = { ...served, helper: "/cache/pane-ade-host" };
    const far = await createRemoteHost("far", async (call) =>
      serveHostCall(sent, hostCallSchema.parse(call)),
    );
    expect(far.helper).toBe("/cache/pane-ade-host");
  });

  test("asks the served host for its ripgrep's path, which is none on this machine's host", async () => {
    expect(remote.ripgrep).toBeNull();
    const sent: Host = { ...served, ripgrep: "/cache/bin/rg-abc" };
    const far = await createRemoteHost("far", async (call) =>
      serveHostCall(sent, hostCallSchema.parse(call)),
    );
    expect(far.ripgrep).toBe("/cache/bin/rg-abc");
  });

  test.skipIf(process.platform === "win32")(
    "lists, stats and canonicalizes like the host it serves",
    async () => {
      await mkdir(join(dir, "sub"));
      await writeFile(join(dir, "a.txt"), "hello");
      await symlink(join(dir, "sub"), join(dir, "link"));
      const names = (await remote.fs.readdir(dir)).map((entry) => entry.name).sort();
      expect(names).toEqual(["a.txt", "link", "sub"]);
      expect(await remote.fs.stat(join(dir, "a.txt"))).toMatchObject({ size: 5, isFile: true });
      expect(await remote.fs.lstat(join(dir, "link"))).toMatchObject({ isSymlink: true });
      expect(await remote.fs.realpath(join(dir, "link"))).toBe(join(dir, "sub"));
    },
  );

  test("moves bytes that are not text without changing them", async () => {
    const bytes = new Uint8Array([0, 255, 128, 10, 13, 200]);
    await remote.fs.writeFile(join(dir, "blob.bin"), bytes);
    expect(await remote.fs.readFile(join(dir, "blob.bin"))).toEqual(bytes);
    expect(
      new Uint8Array(await (await remote.fs.blob(join(dir, "blob.bin"))).arrayBuffer()),
    ).toEqual(bytes);
  });

  test("creates a directory, with its parents when asked, and an existing one is not an error", async () => {
    await remote.fs.mkdir(join(dir, "a"));
    expect((await remote.fs.stat(join(dir, "a"))).isDirectory).toBe(true);
    await remote.fs.mkdir(join(dir, "b", "c", "d"), { recursive: true });
    expect((await remote.fs.stat(join(dir, "b", "c", "d"))).isDirectory).toBe(true);
    await remote.fs.mkdir(join(dir, "b"), { recursive: true });
  });

  test("a directory whose parent is missing fails with ENOENT unless parents are asked for", async () => {
    const error = await remote.fs
      .mkdir(join(dir, "no", "parent"))
      .catch((caught: unknown) => caught);
    expect(codeOf(error)).toBe("ENOENT");
  });

  test("renames a file over another in one step", async () => {
    await writeFile(join(dir, "staging"), "new");
    await writeFile(join(dir, "target"), "old");
    await remote.fs.rename(join(dir, "staging"), join(dir, "target"));
    expect(await Bun.file(join(dir, "target")).text()).toBe("new");
    expect(await Bun.file(join(dir, "staging")).exists()).toBe(false);
  });

  test("renaming a file that is not there fails with ENOENT", async () => {
    const error = await remote.fs
      .rename(join(dir, "nope"), join(dir, "target"))
      .catch((caught: unknown) => caught);
    expect(codeOf(error)).toBe("ENOENT");
  });

  test("writes text as UTF-8", async () => {
    await remote.fs.writeFile(join(dir, "note.txt"), "héllo — ünïcode");
    expect(await Bun.file(join(dir, "note.txt")).text()).toBe("héllo — ünïcode");
  });

  test("a failure keeps its Node code, so missing and permission stay apart", async () => {
    const error = await remote.fs.stat(join(dir, "nope")).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(codeOf(error)).toBe("ENOENT");
  });

  test.skipIf(process.platform === "win32")(
    "runs a command and returns what it wrote and its exit code",
    async () => {
      const result = await remote.exec.run("sh", ["-c", "printf out; printf err >&2; exit 3"]);
      expect(result).toEqual({ stdout: "out", stderr: "err", exitCode: 3 });
    },
  );

  test.skipIf(process.platform === "win32")(
    "runs in the given directory with the caller's environment, and an undefined entry removes one",
    async () => {
      process.env.PANE_ADE_PROTOCOL_TEST = "present";
      try {
        const result = await remote.exec.run(
          "sh",
          ["-c", 'pwd; printf "%s|%s" "$ADDED" "${PANE_ADE_PROTOCOL_TEST-gone}"'],
          { cwd: dir, env: { ADDED: "yes", PANE_ADE_PROTOCOL_TEST: undefined } },
        );
        expect(result.stdout).toBe(`${dir}\nyes|gone`);
      } finally {
        delete process.env.PANE_ADE_PROTOCOL_TEST;
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "a command stopped by its timeout has no exit code",
    async () => {
      expect((await remote.exec.run("sleep", ["5"], { timeoutMs: 100 })).exitCode).toBeNull();
    },
  );

  test.skipIf(process.platform === "win32")(
    "a command that prints more than it may is stopped and fails with ENOBUFS",
    async () => {
      const error = await remote.exec
        .run("sh", ["-c", "yes | head -c 100000"], { maxOutputBytes: 1000 })
        .catch((caught: unknown) => caught);
      expect(codeOf(error)).toBe("ENOBUFS");
    },
  );

  test.skipIf(process.platform === "win32")(
    "a command within its output limit returns everything",
    async () => {
      const result = await remote.exec.run("sh", ["-c", "printf out; printf err >&2"], {
        maxOutputBytes: 6,
      });
      expect(result).toEqual({ stdout: "out", stderr: "err", exitCode: 0 });
    },
  );

  test("a missing program fails with ENOENT", async () => {
    const error = await remote.exec.run("pane-ade-no-such-program", []).catch((c: unknown) => c);
    expect(codeOf(error)).toBe("ENOENT");
  });

  test("one operation is one call, so nothing is read twice", async () => {
    await writeFile(join(dir, "a.txt"), "x");
    calls.length = 0;
    await remote.fs.stat(join(dir, "a.txt"));
    expect(calls).toEqual([{ op: "stat", path: join(dir, "a.txt") }]);
  });
});
