import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DEFAULT_WORKSPACE_ICON, type Host } from "@pane-ade/core";
import {
  migrate,
  openDatabase,
  type PaneAdeDatabase,
  type PaneAdeTransaction,
  type WorkspaceOperation,
  type WorkspaceOperationRunner,
  withTransaction,
} from "@pane-ade/db";
import { createHostLookup, createLocalHost } from "@pane-ade/host";
import { join } from "pathe";
import { listDirsOn, WorkspaceService } from "./index.ts";
import { workspaceMigrations } from "./migrations/index.ts";

let dir: string;
let db: PaneAdeDatabase;
let service: WorkspaceService;
const hosts = createHostLookup();

/*
 * NOTE: The real runner lives in @pane-ade/layout. These tests are about workspace
 * behaviour, so a runner with one transaction per operation is enough.
 */
function testOperations(database: PaneAdeDatabase): WorkspaceOperationRunner {
  return {
    run: async (scopes, task) => {
      const callbacks: (() => void | Promise<void>)[] = [];
      let opened = false;
      const operation: WorkspaceOperation = {
        scopes,
        transaction: <T>(run: (trx: PaneAdeTransaction) => Promise<T>) => {
          if (opened) throw new Error("one transaction per operation");
          opened = true;
          return withTransaction(database, run);
        },
        afterCommit: (_key, callback) => {
          callbacks.push(callback);
        },
      };
      const result = await task(operation);
      for (const callback of callbacks) await callback();
      return result;
    },
  };
}

/** Remove a workspace the way the application does: inside one operation and its transaction. */
function remove(target: WorkspaceService, id: string): Promise<void> {
  return testOperations(db).run([id], (op) =>
    op.transaction((trx) => target.removeIn(op, trx, id)),
  );
}

function folder(name: string): string {
  const path = join(dir, name);
  mkdirSync(path, { recursive: true });
  return path;
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-workspace-"));
  db = openDatabase(join(dir, "pane-ade.db"));
  await migrate(db, workspaceMigrations);
  service = new WorkspaceService(db, testOperations(db), hosts);
});

afterEach(async () => {
  await db.destroy();
  rmSync(dir, { recursive: true, force: true });
});

describe("workspace ensure", () => {
  test("reports created for a new path and not created for a repeat", async () => {
    const path = folder("repo");
    const first = await service.ensure(path);
    const second = await service.ensure(path);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.workspace.id).toBe(first.workspace.id);
  });
});

describe("workspace rename", () => {
  test("names a workspace and null restores the folder name", async () => {
    const added = await service.add(folder("repo"));
    const renamed = await service.rename(added.id, "Work");
    expect(renamed.name).toBe("Work");
    expect((await service.list()).map((w) => w.name)).toEqual(["Work"]);
    expect((await service.rename(added.id, null)).name).toBe("repo");
  });

  test("refuses an unknown workspace", async () => {
    await expect(service.rename("nope", "x")).rejects.toThrow("workspace not found");
  });
});

describe("workspace icon", () => {
  test("a new workspace shows the default icon, and setIcon stores the chosen one", async () => {
    const added = await service.add(folder("repo"));
    expect(added.icon).toBe(DEFAULT_WORKSPACE_ICON);
    const changed = await service.setIcon(added.id, "bot");
    expect(changed.icon).toBe("bot");
    expect((await service.list()).map((w) => w.icon)).toEqual(["bot"]);
  });

  test("refuses an unknown workspace", async () => {
    await expect(service.setIcon("nope", "bot")).rejects.toThrow("workspace not found");
  });
});

describe("recent workspaces", () => {
  test("a removed workspace is remembered newest first and forgotten when re-added", async () => {
    const a = (await service.ensure(folder("a"))).workspace;
    const b = (await service.ensure(folder("b"))).workspace;
    await remove(service, a.id);
    await remove(service, b.id);
    expect(await service.recent()).toEqual([b.path, a.path]);
    await service.ensure(a.path);
    expect(await service.recent()).toEqual([b.path]);
  });

  test("keeps only as many removed paths as the limit allows", async () => {
    const limited = new WorkspaceService(db, testOperations(db), hosts, Date.now, () => 2);
    const a = (await limited.ensure(folder("a"))).workspace;
    const b = (await limited.ensure(folder("b"))).workspace;
    const c = (await limited.ensure(folder("c"))).workspace;
    for (const workspace of [a, b, c]) await remove(limited, workspace.id);
    expect(await limited.recent()).toEqual([c.path, b.path]);
  });

  test("a limit of 0 remembers nothing", async () => {
    const none = new WorkspaceService(db, testOperations(db), hosts, Date.now, () => 0);
    const workspace = (await none.ensure(folder("a"))).workspace;
    await remove(none, workspace.id);
    expect(await none.recent()).toEqual([]);
  });

  test("skips a remembered folder that no longer exists", async () => {
    const gone = (await service.ensure(folder("gone"))).workspace;
    await remove(service, gone.id);
    rmSync(gone.path, { recursive: true });
    expect(await service.recent()).toEqual([]);
  });
});

describe("listDirsOn", () => {
  const here = createLocalHost();

  test("lists the children of a trailing-slash path, folders only, hidden ones apart", async () => {
    folder("alpha");
    folder("beta");
    folder(".hidden");
    writeFileSync(join(dir, "a-file.txt"), "");
    expect(await listDirsOn(here, `${dir}/`)).toEqual([join(dir, "alpha"), join(dir, "beta")]);
  });

  test("completes the last segment as a case-insensitive prefix", async () => {
    folder("Alpha");
    folder("beta");
    expect(await listDirsOn(here, join(dir, "al"))).toEqual([join(dir, "Alpha")]);
  });

  test("shows hidden folders once the segment starts with a dot", async () => {
    folder(".hidden");
    folder("visible");
    expect(await listDirsOn(here, `${dir}/.`)).toEqual([join(dir, ".hidden")]);
  });

  test.skipIf(process.platform === "win32")("counts a link to a folder as a folder", async () => {
    folder("real");
    symlinkSync(join(dir, "real"), join(dir, "link"));
    expect(await listDirsOn(here, `${dir}/`)).toEqual([join(dir, "link"), join(dir, "real")]);
  });

  test("answers nothing for a path that does not exist", async () => {
    expect(await listDirsOn(here, join(dir, "nope", "x"))).toEqual([]);
  });

  test("reads ~ as the home of the host it asks, and nothing typed as that home", async () => {
    folder("one");
    const elsewhere: Host = { ...here, id: "far", home: dir };
    expect(await listDirsOn(elsewhere, "~/")).toEqual([join(dir, "one")]);
    expect(await listDirsOn(elsewhere, "")).toEqual([join(dir, "one")]);
  });

  test("a host that fails is an error, not a folder with nothing in it", async () => {
    const broken: Host = {
      ...here,
      fs: {
        ...here.fs,
        readdir: async () => {
          throw Object.assign(new Error("the connection to the host closed"), { code: "EIO" });
        },
      },
    };
    await expect(listDirsOn(broken, `${dir}/`)).rejects.toThrow(
      "the connection to the host closed",
    );
  });

  test("the service completes on the host it is told, else on the default one", async () => {
    folder("here-only");
    const far = new WorkspaceService(
      db,
      testOperations(db),
      createHostLookup([{ ...here, id: "far", home: dir }]),
      Date.now,
      () => 20,
      () => "far",
    );
    expect(await far.listDirs("~/")).toEqual([join(dir, "here-only")]);
    expect(await far.listDirs(`${dir}/`, "local")).toEqual([join(dir, "here-only")]);
    await expect(far.listDirs("~/", "ghost")).rejects.toThrow("host is not available: ghost");
  });
});

describe("WorkspaceService clock", () => {
  test("stamps a new workspace with the injected clock", async () => {
    const clocked = new WorkspaceService(db, testOperations(db), hosts, () => 5_000);
    const workspace = await clocked.add(folder("repo"));
    expect(workspace.createdAt).toBe(5_000);
    expect(workspace.updatedAt).toBe(5_000);
  });
});

describe("WorkspaceService hosts", () => {
  /** A second host that sees the same files, so a path exists on both. */
  function twin(id: string): Host {
    return { ...createLocalHost(), id };
  }

  function withHosts(...configured: Host[]): WorkspaceService {
    return new WorkspaceService(db, testOperations(db), createHostLookup(configured));
  }

  test("a new workspace runs on the local host by default", async () => {
    const workspace = await service.add(folder("repo"));
    expect(workspace.host).toBe("local");
  });

  test("a workspace that names no host gets the configured default, and a named one wins", async () => {
    let configured = "troy";
    const troy = new WorkspaceService(
      db,
      testOperations(db),
      createHostLookup([twin("troy"), twin("devbox")]),
      Date.now,
      () => 20,
      () => configured,
    );
    expect((await troy.add(folder("a"))).host).toBe("troy");
    expect((await troy.add(folder("b"), "devbox")).host).toBe("devbox");
    expect((await troy.add(folder("c"), "local")).host).toBe("local");
    // NOTE: Read at each add, so a config edit applies to the next one.
    configured = "local";
    expect((await troy.add(folder("d"))).host).toBe("local");
  });

  test("a default host that is not configured fails the add with the reason", async () => {
    const lost = new WorkspaceService(
      db,
      testOperations(db),
      createHostLookup(),
      Date.now,
      () => 20,
      () => "ghost",
    );
    await expect(lost.add(folder("a"))).rejects.toThrow("host is not available: ghost");
  });

  test("keeps the host a workspace was created with", async () => {
    const troy = withHosts(twin("troy"));
    const workspace = await troy.add(folder("repo"), "troy");
    expect(workspace.host).toBe("troy");
    expect((await troy.get(workspace.id))?.host).toBe("troy");
  });

  test("one path on two hosts is two workspaces, and on one host it is one", async () => {
    const both = withHosts(twin("troy"));
    const path = folder("shared");
    const here = await both.add(path);
    const there = await both.add(path, "troy");
    expect(there.id).not.toBe(here.id);
    expect((await both.add(path, "troy")).id).toBe(there.id);
    expect((await both.add(path)).id).toBe(here.id);
    expect(await both.findByPath(path, "troy")).toEqual(there);
  });

  test("refuses a workspace on a host that is not configured", async () => {
    await expect(service.add(folder("repo"), "ghost")).rejects.toThrow(
      "host is not available: ghost",
    );
  });

  test("a host that fails while the folder is checked is an error, not a folder that is missing", async () => {
    const local = createLocalHost();
    const broken: Host = {
      ...local,
      id: "broken",
      fs: {
        ...local.fs,
        stat: async () => {
          throw Object.assign(new Error("the connection to the host closed"), { code: "EIO" });
        },
      },
    };
    await expect(withHosts(broken).add(folder("repo"), "broken")).rejects.toThrow(
      "the connection to the host closed",
    );
  });

  test("a workspace on another host needs an absolute path", async () => {
    const troy = withHosts(twin("troy"));
    await expect(troy.add("~/repo", "troy")).rejects.toThrow("needs an absolute path");
    await expect(troy.add("repo", "troy")).rejects.toThrow("needs an absolute path");
  });

  test("checks the directory on the workspace's host, not on this machine", async () => {
    const local = createLocalHost();
    const blind: Host = {
      ...local,
      id: "blind",
      fs: {
        ...local.fs,
        stat: async () => {
          throw Object.assign(new Error("no such directory"), { code: "ENOENT" });
        },
      },
    };
    await expect(withHosts(blind).add(folder("repo"), "blind")).rejects.toThrow(
      "workspace path is not a directory",
    );
  });

  test("remembers a removed workspace with its host and lists each host's own", async () => {
    const troy = withHosts(twin("troy"));
    const here = await troy.add(folder("here"));
    const there = await troy.add(folder("there"), "troy");
    await remove(troy, there.id);
    await remove(troy, here.id);
    expect(await troy.recent()).toEqual([here.path]);
    expect(await troy.recent("troy")).toEqual([there.path]);
  });

  test("the limit is kept per host, so one host does not push another's folders out", async () => {
    const limited = new WorkspaceService(
      db,
      testOperations(db),
      createHostLookup([twin("troy")]),
      Date.now,
      () => 1,
    );
    const a = await limited.add(folder("a"));
    const b = await limited.add(folder("b"), "troy");
    const c = await limited.add(folder("c"), "troy");
    for (const workspace of [a, b, c]) await remove(limited, workspace.id);
    expect(await limited.recent()).toEqual([a.path]);
    expect(await limited.recent("troy")).toEqual([c.path]);
  });

  test("lists nothing for a host that is not available, and says so", async () => {
    await expect(service.recent("nowhere")).rejects.toThrow("host is not available: nowhere");
  });
});
