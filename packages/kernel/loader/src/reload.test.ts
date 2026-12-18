import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { reloadUserPane } from "./reload.ts";
import { scaffoldPane } from "./scaffold.ts";
import { captureLog } from "./test-support.ts";

let configDir: string;
let host: UserPaneHost | null = null;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-reload-"));
});

afterEach(async () => {
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
});

const serverSource = (value: string) => `import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({ methods: { value: () => ${JSON.stringify(value)} } });
`;

async function start(prepare?: (dir: string) => void, builtinIcons?: ReadonlySet<string>) {
  scaffoldPane({ configDir, id: "notes" });
  const dir = join(configDir, "user-panes/notes");
  writeFileSync(join(dir, "src/server/index.ts"), serverSource("one"));
  prepare?.(dir);
  const logged = captureLog();
  host = await loadUserPanes({
    configDir,
    builtinIds: [],
    selection: { slots: {}, disabled: [] },
    safeMode: false,
    ...(builtinIcons ? { builtinIcons } : {}),
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => ({
      listWorkspaces: async () => [],
      resolveInWorkspace: async (_id, p) => p,
      systemDatabasePath: async () => ":memory:",
    }),
  });
  const pane = host.pane("notes");
  if (!pane) throw new Error("the pane did not load");
  const changed: string[] = [];
  const reload = () => reloadUserPane(pane, (id) => changed.push(id));
  return { dir, logged, changed, reload, server: pane.server };
}

describe("reloadUserPane", () => {
  test("restarts the server on the edited code, logs, notifies and returns no problems", async () => {
    const { dir, changed, logged, reload, server } = await start();
    expect(await server?.call("value", null)).toBe("one");
    writeFileSync(join(dir, "src/server/index.ts"), serverSource("two"));
    expect(await reload()).toEqual([]);
    expect(await server?.call("value", null)).toBe("two");
    expect(changed).toEqual(["notes"]);
    expect(logged.entries().some((entry) => entry.message === "reloaded")).toBe(true);
  });

  test("says a restart is needed once the shared entry changed, not for the schema file or the server code", async () => {
    const { dir, reload } = await start();
    expect(await reload()).toEqual([]);
    const schemas = join(dir, "src/shared/methods.ts");
    writeFileSync(schemas, `${readFileSync(schemas, "utf8")}\n// edited\n`);
    writeFileSync(join(dir, "src/server/index.ts"), serverSource("two"));
    expect(await reload()).toEqual([]);
    const entry = join(dir, "src/shared/index.ts");
    writeFileSync(entry, `${readFileSync(entry, "utf8")}\n// edited\n`);
    const problems = await reload();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("restart pane-ade");
  });

  test("says a restart is needed once package.json changed", async () => {
    const { dir, reload } = await start();
    const manifest = join(dir, "package.json");
    writeFileSync(manifest, `${readFileSync(manifest, "utf8")}\n`);
    const problems = await reload();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("restart pane-ade");
  });

  test("returns a broken edit's problems, logs them and still notifies", async () => {
    const { dir, changed, logged, reload } = await start();
    writeFileSync(join(dir, "src/server/index.ts"), "export default {{");
    const problems = await reload();
    expect(problems.length).toBeGreaterThan(0);
    expect(changed).toEqual(["notes"]);
    expect(logged.entries().some((entry) => entry.message.startsWith("reload: "))).toBe(true);
  });

  test("warns at load and returns a problem on reload for an icon no theme defines, yet still notifies", async () => {
    const { dir, changed, logged, reload } = await start(undefined, new Set(["plus"]));
    // The scaffold's view uses "square", which this theme set lacks.
    expect(
      logged
        .entries()
        .some((entry) => entry.level === "warn" && entry.message.includes('"square"')),
    ).toBe(true);
    const problems = await reload();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('icon "square" is defined by no built-in theme');
    expect(changed).toEqual(["notes"]);

    writeFileSync(join(dir, "notes.css"), '[data-icon="square"] { --icon: url(x); }');
    const manifest = join(dir, "package.json");
    expect(readFileSync(manifest, "utf8")).toContain("notes.css");
    expect(await reload()).toEqual([]);
  });

  test("checks no icon when the host names no built-in icons", async () => {
    const { reload } = await start();
    expect(await reload()).toEqual([]);
  });

  test("applies an edit to the pane's own config file", async () => {
    const { dir, reload, server } = await start((paneDir) => {
      writeFileSync(
        join(paneDir, "src/shared/index.ts"),
        `${readFileSync(join(paneDir, "src/shared/index.ts"), "utf8")}
export const config = { safeParse: (raw: unknown) => ({ success: true, data: raw }) };
`,
      );
      writeFileSync(
        join(paneDir, "src/server/index.ts"),
        serverSource("one").replace('() => "one"', "(_p, ctx) => ctx.config() ?? null"),
      );
      writeFileSync(join(paneDir, "pane-ade.json"), JSON.stringify({ label: "one" }));
    });
    expect(await server?.call("value", null)).toEqual({ label: "one" });
    writeFileSync(join(dir, "pane-ade.json"), JSON.stringify({ label: "two" }));
    expect(await reload()).toEqual([]);
    expect(await server?.call("value", null)).toEqual({ label: "two" });
  });

  test("reports a config file that is not valid JSON and keeps the last good section", async () => {
    const { dir, reload, server } = await start((paneDir) => {
      writeFileSync(
        join(paneDir, "src/shared/index.ts"),
        `${readFileSync(join(paneDir, "src/shared/index.ts"), "utf8")}
export const config = { safeParse: (raw: unknown) => ({ success: true, data: raw }) };
`,
      );
      writeFileSync(
        join(paneDir, "src/server/index.ts"),
        serverSource("one").replace('() => "one"', "(_p, ctx) => ctx.config() ?? null"),
      );
      writeFileSync(join(paneDir, "pane-ade.json"), JSON.stringify({ label: "one" }));
    });
    writeFileSync(join(dir, "pane-ade.json"), "{ nope");
    const problems = await reload();
    expect(problems.some((problem) => problem.includes("not valid JSON"))).toBe(true);
    expect(await server?.call("value", null)).toEqual({ label: "one" });
  });
});
