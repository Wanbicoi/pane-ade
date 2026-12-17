import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { workspaceSchema } from "@pane-ade/core/schema";
import { scaffoldPane } from "@pane-ade/loader";
import { join, normalize } from "pathe";
import { loadPanes, type PanePackageRuntime } from "./panes.ts";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

interface Booted {
  readonly dir: string;
  readonly server: NonNullable<
    NonNullable<ReturnType<PanePackageRuntime["host"]["pane"]>>["server"]
  >;
  readonly services: PaneAdeServices;
  readonly teardown: () => Promise<void>;
}

const SERVER = `import { KERNEL, kernelHost } from "@pane-ade/sdk";
import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({
  methods: {
    make: (path, ctx) => ctx.services.get(KERNEL).createWorkspace(path),
    list: (_p, ctx) => ctx.services.get(KERNEL).listWorkspaces(),
    resolve: ({ id, path }, ctx) => ctx.services.get(KERNEL).resolveInWorkspace(id, path),
    readViaHost: async ({ host: hostId, path }, ctx) => {
      const host = await kernelHost(ctx.services.get(KERNEL), hostId);
      return new TextDecoder().decode(await host.fs.readFile(path));
    },
    runViaHost: async ({ host: hostId, command, args }, ctx) => {
      const host = await kernelHost(ctx.services.get(KERNEL), hostId);
      return host.exec.run(command, args);
    },
    spawnViaHost: async ({ host: hostId, command, args, pty }, ctx) => {
      const host = await kernelHost(ctx.services.get(KERNEL), hostId);
      const decoder = new TextDecoder();
      let out = "";
      const exit = await new Promise((resolve, reject) => {
        host.exec
          .spawn({
            command,
            args,
            ...(pty ? { pty } : {}),
            onData: (bytes) => {
              out += decoder.decode(bytes, { stream: true });
            },
            onExit: resolve,
          })
          .catch(reject);
      });
      return { out, exit };
    },
    codeViaHost: async ({ host: hostId, path }, ctx) => {
      const host = await kernelHost(ctx.services.get(KERNEL), hostId);
      try {
        await host.fs.stat(path);
        return null;
      } catch (error) {
        return error.code ?? "none";
      }
    },
  },
});
`;

// Booting loads a child process, so each variant boots once for all its tests.
async function boot(declared: boolean): Promise<Booted> {
  const dir = normalize(
    realpathSync.native(mkdtempSync(join(tmpdir(), "pane-ade-kernel-service-"))),
  );
  scaffoldPane({ configDir: dir, id: "spawner" });
  const pane = join(dir, "user-panes/spawner");
  writeFileSync(
    join(pane, "package.json"),
    JSON.stringify({
      name: "spawner",
      version: "0.1.0",
      "pane-ade": {
        id: "spawner",
        contract: "1.0",
        themes: [{ name: "T", css: "./t.css", scheme: "dark" }],
        ...(declared ? { requires: ["kernel"] } : {}),
      },
    }),
  );
  writeFileSync(join(pane, "src/server/index.ts"), SERVER);
  const config = join(dir, "config.json");
  writeFileSync(config, "{}");
  const runtime = await loadPanes({ path: config });
  const loaded = loadPaneAdeConfig(
    { path: config, overrides: { database: join(dir, "pane-ade.db") } },
    runtime.composition,
  );
  const configService = new ConfigService({ initial: loaded, reload: { load: () => loaded } });
  const services = await createServices(configService, runtime);
  const server = runtime.host.pane("spawner")?.server;
  if (!server) throw new Error("the pane did not load");
  return {
    dir,
    server,
    services,
    teardown: async () => {
      await shutdownServices(services);
      await runtime.dispose();
      await removeScratch(dir);
    },
  };
}

describe("the kernel as a service provider", () => {
  let declared: Booted;
  let undeclared: Booted;
  beforeAll(async () => {
    declared = await boot(true);
    undeclared = await boot(false);
  }, 120_000);
  afterAll(async () => {
    await declared?.teardown();
    await undeclared?.teardown();
  });

  test("a child pane creates a workspace and lists it through the kernel service", async () => {
    const { dir, server, services } = declared;
    const project = join(dir, "project-make");
    mkdirSync(project);
    const made = workspaceSchema.parse(await server.call("make", project));
    expect(normalize(made.path)).toBe(project);
    expect((await services.workspaces.list()).map((w) => normalize(w.path))).toContain(project);
    const listed = (await server.call("list", null)) as { path: string }[];
    expect(listed.map((w) => normalize(w.path))).toContain(project);
  }, 60_000);

  test("a path resolves from the workspace root and may leave it", async () => {
    const { dir, server } = declared;
    const project = join(dir, "project-resolve");
    mkdirSync(project);
    const made = workspaceSchema.parse(await server.call("make", project));
    expect(await server.call("resolve", { id: made.id, path: "inside.txt" })).toBe(
      join(project, "inside.txt"),
    );
    expect(await server.call("resolve", { id: made.id, path: "../outside" })).toBe(
      join(dir, "outside"),
    );
  }, 60_000);

  test.skipIf(process.platform === "win32")(
    "a child pane reads a file and runs a command on a host",
    async () => {
      const { dir, server } = declared;
      const project = join(dir, "project-host");
      mkdirSync(project);
      writeFileSync(join(project, "notes.txt"), "from the host");
      expect(
        await server.call("readViaHost", {
          host: "local",
          icon: "folder-open",
          path: join(project, "notes.txt"),
        }),
      ).toBe("from the host");
      expect(
        await server.call("runViaHost", {
          host: "local",
          command: "sh",
          args: ["-c", "printf %s hi; exit 2"],
        }),
      ).toEqual({ stdout: "hi", stderr: "", exitCode: 2 });
    },
    60_000,
  );

  test.skipIf(process.platform === "win32")(
    "a child pane starts a process on a host and hears its output and exit through the kernel",
    async () => {
      const { server } = declared;
      expect(
        await server.call("spawnViaHost", {
          host: "local",
          command: "sh",
          args: ["-c", "printf out; printf err >&2; exit 4"],
        }),
      ).toEqual({ out: "out", exit: { code: 4, signal: null } });
    },
    60_000,
  );

  test.skipIf(process.platform === "win32")(
    "a child pane's process can have a terminal of the size it asks for",
    async () => {
      const { server } = declared;
      const result = (await server.call("spawnViaHost", {
        host: "local",
        command: "sh",
        args: ["-c", "stty size"],
        pty: { cols: 100, rows: 30 },
      })) as { out: string; exit: { code: number } };
      expect(result.out).toContain("30 100");
      expect(result.exit.code).toBe(0);
    },
    60_000,
  );

  test("a process on a host that is not configured fails to start with the kernel's reason", async () => {
    const { server } = declared;
    await expect(
      server.call("spawnViaHost", { host: "ghost", command: "true", args: [] }),
    ).rejects.toThrow("host is not available: ghost");
  }, 60_000);

  test("a failure on the host reaches the child pane with its Node code", async () => {
    const { dir, server } = declared;
    expect(
      await server.call("codeViaHost", {
        host: "local",
        icon: "folder-open",
        path: join(dir, "gone"),
      }),
    ).toBe("ENOENT");
  }, 60_000);

  test("a host that is not configured fails with the kernel's reason", async () => {
    const { server } = declared;
    await expect(server.call("readViaHost", { host: "ghost", path: "/tmp/x" })).rejects.toThrow(
      "host is not available: ghost",
    );
  }, 60_000);

  test("a pane that did not declare the kernel is refused", async () => {
    const { server } = undeclared;
    await expect(server.call("list", null)).rejects.toThrow("did not declare");
  }, 60_000);
});
