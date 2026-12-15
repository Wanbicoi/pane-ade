import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { Host, Workspace } from "@pane-ade/core";
import { createHostLookup, createLocalHost } from "@pane-ade/host";
import { join } from "pathe";
import { createWorkspaceLookup, locateOnHost } from "./paths.ts";

let dir: string;
let root: string;
let outside: string;

function workspace(path: string, host = "local"): Workspace {
  return { id: "w1", name: "w1", host, path, icon: "folder-open", createdAt: 0, updatedAt: 0 };
}

function lookup(path: string, host = "local", configured: readonly Host[] = []) {
  return createWorkspaceLookup(
    {
      list: async () => [workspace(path, host)],
      get: async (id) => (id === "w1" ? workspace(path, host) : null),
      getActiveId: async () => "w1",
    },
    createHostLookup(configured),
  );
}

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "pane-ade-paths-")));
  root = join(dir, "workspace");
  outside = join(dir, "outside");
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("resolveInWorkspace", () => {
  test("resolves the root itself and a path below it", async () => {
    await mkdir(join(root, "nested"));
    await writeFile(join(root, "nested", "file.ts"), "");
    const guard = lookup(root);
    expect(await guard.resolve("w1", "")).toBe(root);
    expect(await guard.resolve("w1", "nested/file.ts")).toBe(join(root, "nested", "file.ts"));
  });

  test("keeps a tail that does not exist yet at its resolved location", async () => {
    const guard = lookup(root);
    expect(await guard.resolve("w1", "new/file.ts")).toBe(join(root, "new/file.ts"));
  });

  test("lets a traversal and an absolute path leave the root", async () => {
    await writeFile(join(outside, "file.ts"), "");
    const guard = lookup(root);
    expect(await guard.resolve("w1", "../outside/file.ts")).toBe(join(outside, "file.ts"));
    expect(await guard.resolve("w1", join(outside, "file.ts"))).toBe(join(outside, "file.ts"));
  });

  test.skipIf(process.platform === "win32")(
    "follows a symlink file or directory that points outside",
    async () => {
      await writeFile(join(outside, "secret.ts"), "secret");
      await symlink(join(outside, "secret.ts"), join(root, "link.ts"));
      await symlink(outside, join(root, "link-dir"));
      const guard = lookup(root);
      expect(await guard.resolve("w1", "link.ts")).toBe(join(outside, "secret.ts"));
      expect(await guard.resolve("w1", "link-dir/secret.ts")).toBe(join(outside, "secret.ts"));
    },
  );

  test.skipIf(process.platform === "win32")(
    "follows a symlink that stays inside the root",
    async () => {
      await writeFile(join(root, "real.ts"), "");
      await symlink(join(root, "real.ts"), join(root, "link.ts"));
      expect(await lookup(root).resolve("w1", "link.ts")).toBe(join(root, "real.ts"));
    },
  );

  test("refuses an unknown workspace", async () => {
    await expect(lookup(root).resolve("ghost", "file.ts")).rejects.toThrow("unknown workspace");
  });
});

describe("locateWorkspacePath", () => {
  test("accepts a file in a workspace", async () => {
    await writeFile(join(root, "a.png"), "");
    expect(await locateOnHost(createLocalHost(), join(root, "a.png"))).toEqual({
      ok: true,
      path: join(root, "a.png"),
    });
  });

  test("accepts a file outside every workspace", async () => {
    await writeFile(join(outside, "a.png"), "");
    expect(await locateOnHost(createLocalHost(), join(outside, "a.png"))).toEqual({
      ok: true,
      path: join(outside, "a.png"),
    });
  });

  test.skipIf(process.platform === "win32")("follows a symlink to its target", async () => {
    await writeFile(join(outside, "a.png"), "");
    await symlink(join(outside, "a.png"), join(root, "link.png"));
    expect(await locateOnHost(createLocalHost(), join(root, "link.png"))).toEqual({
      ok: true,
      path: join(outside, "a.png"),
    });
  });

  test("reports a missing path", async () => {
    expect(await locateOnHost(createLocalHost(), join(root, "missing.png"))).toEqual({
      ok: false,
      reason: "missing",
    });
  });
});

describe("a workspace's host", () => {
  /** A host whose files are not on this machine: it answers realpath from a fixed map. */
  function remoteHost(paths: Record<string, string>): Host {
    const local = createLocalHost();
    return {
      id: "remote",
      home: "/home/remote",
      shell: "/bin/sh",
      helper: null,
      ripgrep: null,
      exec: local.exec,
      fs: {
        ...local.fs,
        realpath: async (path) => {
          const real = paths[path];
          if (real === undefined) throw Object.assign(new Error("missing"), { code: "ENOENT" });
          return real;
        },
      },
    };
  }

  test("is the local host unless the workspace names another", async () => {
    expect((await lookup(root).host("w1")).id).toBe("local");
  });

  test("is the configured host the workspace names", async () => {
    const remote = remoteHost({ "/srv/app": "/srv/app" });
    expect((await lookup("/srv/app", "remote", [remote]).host("w1")).id).toBe("remote");
  });

  test("refuses a workspace whose host is not configured instead of using this machine", async () => {
    const guard = lookup(root, "ghost");
    await expect(guard.host("w1")).rejects.toThrow("host is not available: ghost");
    await expect(guard.root("w1")).rejects.toThrow("host is not available: ghost");
    await expect(guard.resolve("w1", "a.txt")).rejects.toThrow("host is not available: ghost");
  });

  test("canonicalizes the root and a relative path on the workspace's host", async () => {
    const remote = remoteHost({ "/srv/app": "/real/app", "/real/app/src": "/real/app/src" });
    const guard = lookup("/srv/app", "remote", [remote]);
    expect(await guard.root("w1")).toBe("/real/app");
    expect(await guard.resolve("w1", "src")).toBe("/real/app/src");
  });

  test("keeps the tail that does not exist yet under the host's resolved ancestor", async () => {
    const remote = remoteHost({ "/srv/app": "/real/app" });
    expect(await lookup("/srv/app", "remote", [remote]).resolve("w1", "new/file.ts")).toBe(
      "/real/app/new/file.ts",
    );
  });

  test("a host that fails is an error, not a folder that is missing", async () => {
    const local = createLocalHost();
    const broken: Host = {
      ...remoteHost({}),
      fs: {
        ...local.fs,
        realpath: async () => {
          throw Object.assign(new Error("the connection to the host closed"), { code: "EIO" });
        },
      },
    };
    const guard = lookup("/srv/app", "remote", [broken]);
    await expect(guard.root("w1")).rejects.toThrow("the connection to the host closed");
    await expect(guard.resolve("w1", "a.txt")).rejects.toThrow("the connection to the host closed");
    await expect(guard.locate("w1", "/srv/app/a.txt")).rejects.toThrow(
      "the connection to the host closed",
    );
  });

  test("reports a root that is missing on its host", async () => {
    const remote = remoteHost({});
    await expect(lookup("/srv/app", "remote", [remote]).root("w1")).rejects.toThrow(
      "workspace root is missing: /srv/app",
    );
  });
});

describe("hostPath", () => {
  const far: Host = { ...createLocalHost(), id: "far", home: "/home/far" };

  test("expands ~ to the home of the workspace's host, not this server's", async () => {
    const named = await lookup("/srv/app", "far", [far]).hostPath("w1", "~/notes/a.md");
    expect(named.host.id).toBe("far");
    expect(named.path).toBe("/home/far/notes/a.md");
  });

  test("normalizes an absolute path", async () => {
    const named = await lookup("/srv/app", "far", [far]).hostPath("w1", "/srv/app/../x/./a.md");
    expect(named.path).toBe("/srv/x/a.md");
  });

  test("refuses a relative path, since a host has no directory to start from", async () => {
    await expect(lookup("/srv/app", "far", [far]).hostPath("w1", "a.md")).rejects.toThrow(
      "path must be absolute",
    );
  });

  test("an unknown workspace and an unconfigured host are errors", async () => {
    await expect(lookup("/srv/app").hostPath("nope", "/a")).rejects.toThrow("unknown workspace");
    await expect(lookup("/srv/app", "gone").hostPath("w1", "/a")).rejects.toThrow(
      "host is not available: gone",
    );
  });
});
