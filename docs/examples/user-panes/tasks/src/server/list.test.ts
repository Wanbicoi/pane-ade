import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TASKS_DEFAULT_CONFIG, type TaskSource, tasksConfigSchema } from "../shared/config.ts";
import { listSource, parseTasks, renderRun, shellQuote, sourceApplies, sourceCwd } from "./list.ts";
import { localHost } from "./local-host.ts";

// The list command runs in `sh`, which Windows has not.
const needsSh = test.skipIf(process.platform === "win32");
const host = localHost;
const dirs: string[] = [];
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-tasks-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function source(patch: Partial<TaskSource> & Pick<TaskSource, "list">): TaskSource {
  return { name: "s", run: "echo {task}", timeoutMs: 2000, ...patch };
}

describe("parseTasks", () => {
  test("a line is a name and text after a tab is the description", () => {
    expect(parseTasks("build\ntest\trun the tests\n\n  \n")).toEqual([
      { name: "build" },
      { name: "test", detail: "run the tests" },
    ]);
  });

  test("a regex picks the name and description and drops other lines", () => {
    const out = "dev  start the server\nnoise\nbuild  compile";
    expect(parseTasks(out, "^(\\w+)\\s+(.+)$")).toEqual([
      { name: "dev", detail: "start the server" },
      { name: "build", detail: "compile" },
    ]);
  });

  test("duplicates collapse to the first", () => {
    expect(parseTasks("a\ta1\na\ta2\nb")).toEqual([{ name: "a", detail: "a1" }, { name: "b" }]);
  });
});

describe("renderRun", () => {
  test("quotes the task so it cannot inject", () => {
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(renderRun("make {task}", "a; rm -rf /")).toBe("make 'a; rm -rf /'");
  });

  test("refuses a multi-line task name", () => {
    expect(() => renderRun("make {task}", "a\nb")).toThrow("unusable task name");
  });
});

describe("listSource", () => {
  needsSh("lists tasks when the detect file exists, skips when it does not", async () => {
    const root = scratch();
    const s = source({ detect: "Makefile", list: "printf 'a\\nb\\n'" });
    expect(await listSource(host, s, root)).toBeUndefined();
    writeFileSync(join(root, "Makefile"), "");
    expect(await listSource(host, s, root)).toEqual({
      source: "s",
      tasks: [{ name: "a" }, { name: "b" }],
    });
  });

  needsSh("detect accepts a glob", async () => {
    const root = scratch();
    writeFileSync(join(root, "x.csproj"), "");
    const result = await listSource(host, source({ detect: "*.csproj", list: "echo ok" }), root);
    expect(result?.tasks).toEqual([{ name: "ok" }]);
  });

  needsSh("a failing command reports its first stderr line", async () => {
    const result = await listSource(host, source({ list: "echo boom >&2; exit 3" }), scratch());
    expect(result).toEqual({ source: "s", tasks: [], error: "boom" });
  });

  test("a host that fails while looking for the detect file is an error, not a source that does not apply", async () => {
    const broken = {
      ...host,
      fs: {
        ...host.fs,
        stat: async () => {
          throw Object.assign(new Error("the connection to the host closed"), { code: "EIO" });
        },
      },
    };
    await expect(
      sourceApplies(broken, source({ detect: "Makefile", list: "echo ok" }), scratch()),
    ).rejects.toThrow("the connection to the host closed");
  });

  needsSh("a slow command times out", async () => {
    const result = await listSource(
      host,
      source({ list: "while true; do :; done", timeoutMs: 150 }),
      scratch(),
    );
    expect(result?.error).toContain("timed out");
  });

  needsSh("a glob in a folder of the workspace is found", async () => {
    const root = scratch();
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "App.csproj"), "");
    const result = await listSource(
      host,
      source({ detect: "src/*.csproj", list: "echo ok" }),
      root,
    );
    expect(result?.tasks).toEqual([{ name: "ok" }]);
  });

  test("a glob that matches nothing skips the source", async () => {
    const root = scratch();
    writeFileSync(join(root, "x.txt"), "");
    expect(
      await listSource(host, source({ detect: "*.csproj", list: "echo ok" }), root),
    ).toBeUndefined();
  });

  needsSh("a command that prints too much is an error, not a flood", async () => {
    const result = await listSource(
      host,
      source({ list: "head -c 1100000 /dev/zero | tr '\\0' 'a'" }),
      scratch(),
    );
    expect(result?.error).toBe("list output is too large");
  });

  needsSh("runs in the source cwd", async () => {
    const root = scratch();
    mkdirSync(join(root, "sub"));
    const result = await listSource(host, source({ list: 'basename "$PWD"', cwd: "sub" }), root);
    expect(result?.tasks).toEqual([{ name: "sub" }]);
  });
});

describe("sourceCwd", () => {
  test("resolves a source cwd under the root", () => {
    expect(sourceCwd("/tmp/root", source({ list: "x", cwd: "sub" }))).toBe("/tmp/root/sub");
    expect(sourceCwd("/tmp/root", source({ list: "x" }))).toBe("/tmp/root");
  });
});

describe("config", () => {
  test("the defaults satisfy the schema", () => {
    expect(tasksConfigSchema.safeParse(TASKS_DEFAULT_CONFIG).success).toBe(true);
  });

  test("rejects duplicate names, a missing {task}, an escaping detect/cwd and a bad regex", () => {
    const base = { name: "a", list: "x", run: "x {task}" };
    const parse = (sources: unknown[]) => tasksConfigSchema.safeParse({ sources }).success;
    expect(parse([base, base])).toBe(false);
    expect(parse([{ ...base, run: "x" }])).toBe(false);
    expect(parse([{ ...base, detect: "../x" }])).toBe(false);
    expect(parse([{ ...base, cwd: "../x" }])).toBe(false);
    expect(parse([{ ...base, cwd: "/etc" }])).toBe(false);
    expect(parse([{ ...base, parse: "(" }])).toBe(false);
    expect(parse([base])).toBe(true);
  });
});
