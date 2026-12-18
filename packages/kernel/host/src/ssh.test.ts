import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SshHostConfig } from "@pane-ade/core";
import { HELPER_PROTOCOL } from "./lines.ts";
import { connectSsh, type HelperBuild, readHelperBuild, sshArgv } from "./ssh.ts";

const HELPER = join(import.meta.dir, "helper-main.ts");
/** The id the test helpers say they are, and the build the server is told about. */
const BUILD = "0123456789abcdef";

let dir: string;
let home: string;
let fakeSsh: string;
let artifact: string;
const live: Array<{ dispose(): void }> = [];

/*
 * A stand-in for `ssh`: it skips the options up to `--`, drops the destination and
 * runs the command on this machine, with a home of its own so what is copied to
 * "the host" lands in a scratch folder. It records each call, so a test can tell a
 * login that probed from one that sent the helper.
 */
async function writeFakeSsh(): Promise<string> {
  const path = join(dir, "ssh");
  await writeFile(
    path,
    `#!/bin/sh
echo "call" >> "${dir}/calls"
while [ "$1" != "--" ]; do
  if [ "$1" = "-o" ] && [ "$2" = "FailLogin=yes" ]; then
    echo "Permission denied (publickey)." >&2
    exit 255
  fi
  shift
done
shift
shift
export HOME="${home}"
exec sh -c "$1"
`,
  );
  await chmod(path, 0o755);
  return path;
}

function build(artifact: string | null): HelperBuild {
  return { id: BUILD, artifactFor: () => artifact };
}

async function writeArtifact(): Promise<string> {
  const path = join(dir, "artifact");
  await writeFile(
    path,
    `#!/bin/sh\nPANE_ADE_HELPER_ID=${BUILD} exec "${process.execPath}" "${HELPER}"\n`,
  );
  await chmod(path, 0o755);
  return path;
}

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-ssh-")));
  home = join(dir, "home");
  await mkdir(home);
  fakeSsh = await writeFakeSsh();
  artifact = await writeArtifact();
});

afterEach(async () => {
  for (const connection of live.splice(0)) connection.dispose();
  await rm(dir, { recursive: true, force: true });
});

const config = (overrides: Partial<SshHostConfig> = {}): SshHostConfig => ({
  type: "ssh",
  destination: "troy@localhost",
  sshArgs: [],
  ...overrides,
});

async function calls(): Promise<number> {
  const file = Bun.file(join(dir, "calls"));
  return (await file.exists()) ? (await file.text()).trim().split("\n").length : 0;
}

async function installed(): Promise<string[]> {
  try {
    return await readdir(join(home, ".cache", "pane-ade"));
  } catch {
    return [];
  }
}

describe("sshArgv", () => {
  test("never asks a question, and puts the destination after -- so it cannot be read as an option", () => {
    const argv = sshArgv(config(), "run it");
    expect(argv.slice(0, 7)).toEqual([
      "ssh",
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      "-o",
    ]);
    expect(argv.slice(-3)).toEqual(["--", "troy@localhost", "run it"]);
  });

  test("passes the port, the key and any extra option before the destination", () => {
    const argv = sshArgv(
      config({ port: 2222, identityFile: "/k/id", sshArgs: ["-J", "bastion"] }),
      "go",
    );
    const before = argv.slice(0, argv.indexOf("--"));
    expect(before).toEqual(expect.arrayContaining(["-p", "2222", "-i", "/k/id", "-J", "bastion"]));
    expect(before).toContain("IdentitiesOnly=yes");
  });

  test("uses the ssh program it is told to", () => {
    expect(sshArgv(config(), "x", "/usr/bin/ssh")[0]).toBe("/usr/bin/ssh");
  });
});

describe.skipIf(process.platform === "win32")("connecting over ssh", () => {
  test("sends the helper to a host that does not have it, then runs it", async () => {
    const connection = await connectSsh("troy", config(), {
      ssh: fakeSsh,
      build: build(artifact),
    });
    live.push(connection);
    expect(connection.hello.id).toBe(BUILD);
    expect(await installed()).toEqual([expect.stringContaining(`pane-ade-host-${BUILD}-`)]);
    expect((await connection.host.exec.run("sh", ["-c", "printf ok"])).stdout).toBe("ok");
    expect(connection.host.home).toBe(home);
  });

  test("a host that already has the helper is not sent it again", async () => {
    const kinds = new Map<string, "windows" | "posix">();
    live.push(await connectSsh("troy", config(), { ssh: fakeSsh, build: build(artifact), kinds }));
    const logins = await calls();
    live.push(
      await connectSsh("troy", config(), {
        ssh: fakeSsh,
        kinds,
        build: {
          id: BUILD,
          artifactFor: () => {
            throw new Error("the helper was sent again");
          },
        },
      }),
    );
    // The host is known to be POSIX, so no Windows probe: a probe and the run, no upload in between.
    expect((await calls()) - logins).toBe(2);
  });

  test("leaves no half-copied helper behind", async () => {
    live.push(await connectSsh("troy", config(), { ssh: fakeSsh, build: build(artifact) }));
    expect((await installed()).some((name) => name.endsWith(".part"))).toBe(false);
  });

  test("uses a helper the config names and sends nothing", async () => {
    const connection = await connectSsh("troy", config({ helperPath: artifact }), {
      ssh: fakeSsh,
      build: {
        id: BUILD,
        artifactFor: () => {
          throw new Error("the helper was sent");
        },
      },
    });
    live.push(connection);
    expect(await installed()).toEqual([]);
    expect(connection.hello.id).toBe(BUILD);
  });

  test("reads ~ in the helper's path as the home of the host", async () => {
    await writeFile(
      join(home, "my helper"),
      `#!/bin/sh\nPANE_ADE_HELPER_ID=${BUILD} exec "${process.execPath}" "${HELPER}"\n`,
    );
    await chmod(join(home, "my helper"), 0o755);
    const connection = await connectSsh("troy", config({ helperPath: "~/my helper" }), {
      ssh: fakeSsh,
      build: build(null),
    });
    live.push(connection);
    expect(connection.hello.id).toBe(BUILD);
  });

  test("says what to do when there is no helper to send for the host's platform", async () => {
    await expect(
      connectSsh("troy", config(), { ssh: fakeSsh, build: build(null) }),
    ).rejects.toThrow(/there is no helper for it to send.*bun run build:host/);
  });

  test("refuses a helper that is not the build this server has, and says what to do", async () => {
    const other = join(dir, "other");
    await writeFile(
      other,
      `#!/bin/sh\nPANE_ADE_HELPER_ID=fedcba9876543210 exec "${process.execPath}" "${HELPER}"\n`,
    );
    await chmod(other, 0o755);
    await expect(
      connectSsh("troy", config({ helperPath: other }), { ssh: fakeSsh, build: build(null) }),
    ).rejects.toThrow(
      /is build fedcba9876543210, not this server's build 0123456789abcdef.*bun run build:host.*helperPath/,
    );
  });

  test("refuses a helper that speaks another protocol", async () => {
    const old = join(dir, "old");
    await writeFile(
      old,
      `#!/bin/sh\necho '{"hello":{"id":"${BUILD}","protocol":99,"home":"/h","environment":{"captured":true}}}'\ncat >/dev/null\n`,
    );
    await chmod(old, 0o755);
    await expect(
      connectSsh("troy", config({ helperPath: old }), { ssh: fakeSsh, build: build(null) }),
    ).rejects.toThrow(
      new RegExp(
        `speaks protocol 99 and this server speaks ${HELPER_PROTOCOL}.*bun run build:host`,
      ),
    );
  });

  test("says to build the helper when there is no build to send or check against", async () => {
    const empty = join(dir, "empty");
    await mkdir(empty);
    process.env.PANE_ADE_HOST_DIR = empty;
    try {
      await expect(
        connectSsh("troy", config(), { ssh: fakeSsh, releaseBuild: async () => null }),
      ).rejects.toThrow(/no helper build.*bun run build:host/);
    } finally {
      delete process.env.PANE_ADE_HOST_DIR;
    }
  });

  test("a refused login fails with ssh's own reason", async () => {
    await expect(
      connectSsh("troy", config({ sshArgs: ["-o", "FailLogin=yes"] }), {
        ssh: fakeSsh,
        build: build(artifact),
      }),
    ).rejects.toThrow("could not reach host troy: Permission denied (publickey).");
  });

  test("ending the connection stops what it started on the host", async () => {
    const connection = await connectSsh("troy", config(), {
      ssh: fakeSsh,
      build: build(artifact),
    });
    let said = "";
    const decoder = new TextDecoder();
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
    const alive = (): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    expect(alive()).toBe(true);
    connection.dispose();
    await connection.closed;
    while (alive() && Date.now() < deadline) await Bun.sleep(20);
    expect(alive()).toBe(false);
  });
});

describe("reading the helper build", () => {
  test("takes the id from the file the build wrote, and the program of a platform from beside it", async () => {
    const built = join(dir, "built");
    await mkdir(built);
    await writeFile(join(built, "helper-id"), `${BUILD}\n`);
    const found = await readHelperBuild(built);
    expect(found?.id).toBe(BUILD);
    expect(found?.artifactFor("linux-x64")).toBe(join(built, "pane-ade-host-linux-x64"));
  });

  test("a folder with no id, or one that is not an id, has no build", async () => {
    const built = join(dir, "built");
    await mkdir(built);
    expect(await readHelperBuild(built)).toBeNull();
    await writeFile(join(built, "helper-id"), "not an id; rm -rf\n");
    expect(await readHelperBuild(built)).toBeNull();
  });
});
