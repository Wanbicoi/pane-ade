import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Host } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import { rgPath } from "@vscode/ripgrep";
import { DEFAULT_SEARCH_RULES } from "../shared/index.ts";
import { listFiles, searchText } from "./ripgrep.ts";

const here = createLocalHost();

/** A host named `id` that runs on this machine, recording the program each process asked for. */
function namedHost(id: string, programs: string[]): Host {
  return {
    ...here,
    id,
    exec: {
      ...here.exec,
      // NOTE: This machine has the bundled ripgrep, not necessarily an `rg` on its PATH.
      spawn: (options) => {
        programs.push(options.command);
        return here.exec.spawn(
          options.command === "rg" ? { ...options, command: rgPath } : options,
        );
      },
    },
  };
}

const dirs: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-ripgrep-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe("ripgrep searchText", () => {
  test("a finished search is not partial", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    const result = await searchText(here, root, "Needle", 10);
    expect(result.partial).toBe(false);
    expect(result.matches.map((hit) => hit.relative)).toEqual(["a.ts"]);
  });

  test("a match in a folder is named by a slash-separated path under the root", async () => {
    const root = workspace();
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "sub", "a.ts"), "Needle\n");
    const [hit] = (await searchText(here, root, "Needle", 10)).matches;
    expect(hit?.relative).toBe("sub/a.ts");
    expect(hit?.path.endsWith("/sub/a.ts")).toBe(true);
    expect(hit?.path.includes("\\")).toBe(false);
    expect(await listFiles(here, root, 10)).toEqual(["sub/a.ts"]);
  });

  test("a spent timeout skips the search and is marked partial", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    // NOTE: A zero timeout must not race the process: the file matches, so a search
    // that ran would return it.
    expect(await searchText(here, root, "Needle", 10, undefined, 0)).toEqual({
      matches: [],
      partial: true,
    });
  });

  test("a cancelled search is marked partial", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    const result = await searchText(here, root, "Needle", 10, AbortSignal.abort());
    expect(result).toEqual({ matches: [], partial: true });
  });
});

describe("ripgrep on another host", () => {
  test("the ignore patterns reach ripgrep as a file on the host, written once", async () => {
    const root = workspace();
    const home = workspace();
    mkdirSync(join(root, "gen"));
    writeFileSync(join(root, "gen", "out.ts"), "x\n");
    writeFileSync(join(root, "keep.ts"), "x\n");
    const host: Host = { ...namedHost("devbox", []), home };
    const rules = { ...DEFAULT_SEARCH_RULES, ignore: ["gen/"] };

    expect(await listFiles(host, root, 10, rules)).toEqual(["keep.ts"]);
    expect(await listFiles(host, root, 10, rules)).toEqual(["keep.ts"]);

    const cache = join(home, ".cache", "pane-ade");
    expect(readdirSync(cache).filter((name) => name.endsWith(".ignore"))).toHaveLength(1);
    expect(readdirSync(cache)).toHaveLength(1);
  });

  test("runs the ripgrep the host's helper unpacked, not the server's and not an rg on the PATH", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    const programs: string[] = [];
    const host: Host = { ...namedHost("devbox", programs), ripgrep: "/cache/bin/rg-abc" };
    await searchText(
      {
        ...host,
        exec: {
          ...host.exec,
          spawn: (options) => {
            programs.push(options.command);
            return here.exec.spawn({ ...options, command: rgPath });
          },
        },
      },
      root,
      "Needle",
      10,
    );
    expect(programs.at(-1)).toBe("/cache/bin/rg-abc");
  });

  test("a Windows host's match paths are read as wire paths: `\\` separates, the drive is kept", async () => {
    const windows: Host = {
      ...here,
      id: "win",
      home: "C:/Users/me",
      // The host is not this machine: its files are not written here. The ignore file is "already there".
      fs: { ...here.fs, stat: () => here.fs.stat(tmpdir()) },
      exec: {
        ...here.exec,
        spawn: async (options) => {
          const line = JSON.stringify({
            type: "match",
            data: {
              path: { text: ".\\sub\\é a.txt" },
              lines: { text: "needle\r\n" },
              line_number: 3,
              submatches: [{ start: 0 }],
            },
          });
          options.onData?.(new TextEncoder().encode(`${line}\n`));
          queueMicrotask(() => options.onExit?.({ code: 0, signal: null }));
          return { pid: null, write() {}, resize() {}, kill() {}, close() {} };
        },
      },
    };
    const [hit] = (await searchText(windows, "C:/Users/me/work", "needle", 10)).matches;
    expect(hit).toMatchObject({
      relative: "sub/é a.txt",
      path: "C:/Users/me/work/sub/é a.txt",
      line: 3,
    });
  });

  test("runs the host's own rg when its helper has none to give", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    const programs: string[] = [];
    const host = namedHost("devbox", programs);

    const result = await searchText(host, root, "Needle", 10);
    const files = await listFiles(host, root, 10);

    expect(programs).toEqual(["rg", "rg"]);
    expect(result.matches.map((hit) => hit.relative)).toEqual(["a.ts"]);
    expect(files).toEqual(["a.ts"]);
  });

  test("the bundled ripgrep runs on the local host", async () => {
    const root = workspace();
    writeFileSync(join(root, "a.ts"), "Needle\n");
    const programs: string[] = [];

    await listFiles(namedHost("local", programs), root, 10);

    expect(programs).toEqual([rgPath]);
  });

  test("a host without rg is refused with a message that names the program and the host", async () => {
    const missing: Host = {
      ...here,
      id: "devbox",
      exec: {
        ...here.exec,
        spawn: async () => {
          throw Object.assign(new Error("spawn rg ENOENT"), { code: "ENOENT" });
        },
      },
    };

    await expect(searchText(missing, workspace(), "Needle", 10)).rejects.toThrow(
      "search needs ripgrep: the helper on host devbox could not unpack its own (the connection warned why) and no rg is on the user's login PATH there",
    );
  });

  test("an unpacked ripgrep that is gone is a different message: reconnect", async () => {
    const gone: Host = {
      ...here,
      id: "devbox",
      ripgrep: "/cache/bin/rg-abc",
      exec: {
        ...here.exec,
        spawn: async () => {
          throw Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
        },
      },
    };
    await expect(searchText(gone, workspace(), "Needle", 10)).rejects.toThrow(
      "the ripgrep the helper unpacked on host devbox is gone (/cache/bin/rg-abc): reconnect the host",
    );
  });

  test("any other failure to start names the host too", async () => {
    const broken: Host = {
      ...here,
      id: "devbox",
      exec: {
        ...here.exec,
        spawn: async () => {
          throw new Error("host connection lost");
        },
      },
    };

    await expect(listFiles(broken, workspace(), 10)).rejects.toThrow(
      "ripgrep failed to start on host devbox: host connection lost",
    );
  });
});
