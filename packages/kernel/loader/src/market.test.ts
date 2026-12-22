import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bunCommandRunner, type CommandRunner } from "@pane-ade/sdk/server";
import { discoverPanes } from "./discover.ts";
import {
  fetchIndex,
  installPane,
  listInstalled,
  previewPane,
  removePanePackage,
  searchIndex,
  updatePanePackage,
} from "./market.ts";

const BUILTINS = ["explorer", "terminal"];
const RUNNER = bunCommandRunner;

let root: string;
let configDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pane-ade-market-"));
  configDir = join(root, "config");
  mkdirSync(configDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function sh(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd },
  );
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function commit(dir: string, files: Record<string, string>): string {
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, ".git"))) sh(dir, "init", "-q");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "x");
  return sh(dir, "rev-parse", "HEAD");
}

function paneFiles(
  id: string,
  extra: { slot?: string; capabilities?: string[]; server?: string } = {},
): Record<string, string> {
  return {
    "package.json": JSON.stringify({
      name: `f-${id}`,
      version: "1.0.0",
      "pane-ade": {
        id,
        contract: "2.0",
        themes: [{ name: "T", css: "./t.css", scheme: "dark" }],
        ...(extra.slot ? { slot: extra.slot } : {}),
        ...(extra.capabilities ? { capabilities: extra.capabilities } : {}),
      },
    }),
    "src/shared/index.ts": "export const manifest = {};\n",
    ...(extra.server ? { "src/server/index.ts": extra.server } : {}),
  };
}

function entry(id: string, repo: string, more: Record<string, unknown> = {}) {
  return { id, name: id, description: `the ${id} pane`, repo, ...more };
}

function indexRepo(panes: unknown[]): string {
  const dir = join(root, "index-repo");
  commit(dir, { "index.json": JSON.stringify({ version: 1, userPanes: panes }) });
  return dir;
}

describe("index", () => {
  test("rejects invalid JSON, wrong version, bad ids and duplicates", () => {
    const dir = join(root, "plain");
    const put = (text: string) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "index.json"), text);
    };
    put("{nope");
    expect(() => fetchIndex(configDir, dir, RUNNER)).toThrow("not valid JSON");
    put(JSON.stringify({ version: 2, userPanes: [] }));
    expect(() => fetchIndex(configDir, dir, RUNNER)).toThrow("invalid index");
    put(JSON.stringify({ version: 1, userPanes: [entry("Bad_Id", "x")] }));
    expect(() => fetchIndex(configDir, dir, RUNNER)).toThrow("userPanes.0.id");
    put(JSON.stringify({ version: 1, userPanes: [entry("a", "x"), entry("a", "y")] }));
    expect(() => fetchIndex(configDir, dir, RUNNER)).toThrow('duplicate id "a"');
  });

  test("a git index repo is cloned, then fast-forwarded", () => {
    const repo = indexRepo([entry("one", "x")]);
    expect(fetchIndex(configDir, repo, RUNNER).userPanes.map((item) => item.id)).toEqual(["one"]);
    commit(repo, { "index.json": JSON.stringify({ version: 1, userPanes: [entry("two", "x")] }) });
    expect(fetchIndex(configDir, repo, RUNNER).userPanes.map((item) => item.id)).toEqual(["two"]);
  });

  test("a repository without index.json is reported", () => {
    const repo = join(root, "empty");
    commit(repo, { "README.md": "hi" });
    expect(() => fetchIndex(configDir, repo, RUNNER)).toThrow("no index.json");
  });

  test("refuses a source that looks like a git option", () => {
    expect(() => fetchIndex(configDir, "--upload-pack=evil", RUNNER)).toThrow(
      'must not start with "-"',
    );
  });

  test("search matches every word across id, name, description and slot", () => {
    const index = fetchIndex(
      configDir,
      indexRepo([
        entry("tree", "x", { slot: "explorer", description: "a fast file tree" }),
        entry("notes", "x", { description: "scratch notes" }),
      ]),
      RUNNER,
    );
    expect(searchIndex(index, "file tree").map((item) => item.id)).toEqual(["tree"]);
    expect(searchIndex(index, "explorer").map((item) => item.id)).toEqual(["tree"]);
    expect(searchIndex(index, "").map((item) => item.id)).toEqual(["tree", "notes"]);
    expect(searchIndex(index, "nothing like this")).toEqual([]);
  });
});

describe("install", () => {
  test("installs after confirm, writes the lock, and the pane is discoverable", async () => {
    const repo = join(root, "notes-repo");
    const head = commit(repo, paneFiles("notes", { capabilities: ["fs.read"] }));
    let shown = "";
    const result = await installPane({
      configDir,
      entry: entry("notes", repo),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: (preview) => {
        shown = `${preview.id} ${preview.capabilities.join(",")}`;
        return true;
      },
    });
    expect(result.installed).toBe(true);
    expect(shown).toBe("notes fs.read");
    expect(existsSync(join(configDir, "user-panes/notes/.git"))).toBe(false);
    const lock = listInstalled(configDir);
    expect(lock).toHaveLength(1);
    expect(lock[0]).toMatchObject({ id: "notes", repo, ref: null, commit: head });
    const found = discoverPanes(configDir);
    expect(found.map((pane) => pane.id)).toEqual(["notes"]);
    expect(
      readdirSync(join(configDir, ".market")).filter((name) => name.startsWith("tmp-")),
    ).toEqual([]);
  });

  test("records the injected clock as the install time", async () => {
    const repo = join(root, "notes-repo");
    commit(repo, paneFiles("notes"));
    await installPane({
      configDir,
      entry: entry("notes", repo),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => true,
      now: () => Date.parse("2020-01-02T03:04:05.000Z"),
    });
    expect(listInstalled(configDir)[0]?.installedAt).toBe("2020-01-02T03:04:05.000Z");
  });

  test("declining leaves nothing behind", async () => {
    const repo = join(root, "notes-repo");
    commit(repo, paneFiles("notes"));
    const result = await installPane({
      configDir,
      entry: entry("notes", repo),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => false,
    });
    expect(result.installed).toBe(false);
    expect(existsSync(join(configDir, "user-panes"))).toBe(false);
    expect(existsSync(join(configDir, "market.lock.json"))).toBe(false);
    expect(readdirSync(join(configDir, ".market"))).toEqual([]);
  });

  test("refuses a pane whose id differs from the index entry", async () => {
    const repo = join(root, "r");
    commit(repo, paneFiles("actual"));
    await expect(
      installPane({
        configDir,
        entry: entry("listed", repo),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow('does not match "listed"');
    expect(existsSync(join(configDir, "user-panes"))).toBe(false);
  });

  test("refuses a built-in id unless the pane declares that slot", async () => {
    const bad = join(root, "bad");
    commit(bad, paneFiles("explorer"));
    await expect(
      installPane({
        configDir,
        entry: entry("explorer", bad),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow("is a built-in pane");

    const good = join(root, "good");
    commit(good, paneFiles("explorer", { slot: "explorer" }));
    const result = await installPane({
      configDir,
      entry: entry("explorer", good, { slot: "explorer" }),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => true,
    });
    expect(result.installed).toBe(true);
  });

  test("refuses an unknown slot, an index/slot disagreement, and a non-pane repo", async () => {
    const unknown = join(root, "u");
    commit(unknown, paneFiles("tree", { slot: "nonsense" }));
    await expect(
      installPane({
        configDir,
        entry: entry("tree", unknown),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow('slot "nonsense" is not a built-in');

    const plain = join(root, "p");
    commit(plain, paneFiles("tree"));
    await expect(
      installPane({
        configDir,
        entry: entry("tree", plain, { slot: "explorer" }),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow("the index says slot");

    const notPane = join(root, "n");
    commit(notPane, { "README.md": "hi" });
    await expect(
      installPane({
        configDir,
        entry: entry("x", notPane),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow("not a valid pane");
  });

  test("refuses to install over an existing pane folder", async () => {
    const repo = join(root, "r");
    commit(repo, paneFiles("notes"));
    const options = {
      configDir,
      entry: entry("notes", repo),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => true,
    };
    await installPane(options);
    await expect(installPane(options)).rejects.toThrow("already installed");
  });

  test("preview scans for risky API use without installing", () => {
    const repo = join(root, "risky");
    commit(
      repo,
      paneFiles("risky", {
        server: [
          `import { defineServerPane } from "@pane-ade/sdk/server";`,
          `export default defineServerPane({ methods: {`,
          `  a: () => Bun.spawn(["ls"]),`,
          `  b: () => fetch("https://example.com"),`,
          `  c: (p) => eval(String(p)),`,
          `  d: () => process.env.HOME,`,
          `  e: (p) => import(String(p)),`,
          `} });`,
        ].join("\n"),
      }),
    );
    const preview = previewPane(configDir, entry("risky", repo), BUILTINS, RUNNER);
    const kinds = new Set(preview.detected.map((item) => item.kind));
    expect(kinds).toEqual(new Set(["process", "network", "eval", "env", "dynamic-import"]));
    const spawn = preview.detected.find((item) => item.kind === "process");
    expect(spawn).toMatchObject({ file: "src/server/index.ts", line: 3 });
    expect(preview.files.map((file) => file.path)).toContain("package.json");
    expect(preview.totalBytes).toBeGreaterThan(0);
    expect(existsSync(join(configDir, "user-panes"))).toBe(false);
  });

  test("a repository named like an option is refused", async () => {
    await expect(
      installPane({
        configDir,
        entry: entry("notes", "--upload-pack=evil"),
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow('must not start with "-"');
  });

  test("a failed clone reports git's error and leaves nothing behind", async () => {
    const calls: { command: string; args: readonly string[]; cwd?: string }[] = [];
    const runner: CommandRunner = {
      run(command, args, options) {
        calls.push({ command, args, ...(options?.cwd ? { cwd: options.cwd } : {}) });
        return { stdout: "", stderr: "fatal: repository not found\n", exitCode: 128 };
      },
      spawn() {
        throw new Error("the marketplace never spawns a long-lived process");
      },
    };
    await expect(
      installPane({
        configDir,
        entry: entry("notes", "https://example.invalid/notes.git"),
        builtinIds: BUILTINS,
        runner,
        confirm: () => true,
      }),
    ).rejects.toThrow("git clone failed: fatal: repository not found");
    expect(calls[0]?.command).toBe("git");
    expect(calls[0]?.args).toEqual([
      "-c",
      "protocol.ext.allow=never",
      "-c",
      "core.hooksPath=/dev/null",
      "clone",
      "--depth",
      "1",
      "--no-tags",
      "--single-branch",
      "--",
      "https://example.invalid/notes.git",
      expect.any(String),
    ]);
    expect(existsSync(join(configDir, "user-panes"))).toBe(false);
    expect(existsSync(join(configDir, "market.lock.json"))).toBe(false);
  });
});

describe("update and remove", () => {
  async function installNotes(repo: string) {
    await installPane({
      configDir,
      entry: entry("notes", repo),
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => true,
    });
  }

  test("an unchanged repository is up to date and asks nothing", async () => {
    const repo = join(root, "notes-repo");
    commit(repo, paneFiles("notes"));
    await installNotes(repo);
    let asked = false;
    const result = await updatePanePackage({
      configDir,
      id: "notes",
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => {
        asked = true;
        return true;
      },
    });
    expect(result).toEqual({ updated: false, reason: "up-to-date" });
    expect(asked).toBe(false);
  });

  test("an update shows what changed in capabilities and detected use, then applies", async () => {
    const repo = join(root, "notes-repo");
    commit(repo, paneFiles("notes", { capabilities: ["fs.read"] }));
    await installNotes(repo);
    const next = commit(
      repo,
      paneFiles("notes", {
        capabilities: ["fs.read", "net"],
        server: `export default { methods: { x: () => fetch("https://example.com") } };\n`,
      }),
    );
    const seen: { added?: string[]; detected?: number } = {};
    const result = await updatePanePackage({
      configDir,
      id: "notes",
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: (_preview, diff) => {
        seen.added = diff.capabilitiesAdded;
        seen.detected = diff.detectedAdded.length;
        return true;
      },
    });
    expect(result).toEqual({ updated: true });
    expect(seen).toEqual({ added: ["net"], detected: 1 });
    expect(listInstalled(configDir)[0]?.commit).toBe(next);
    expect(existsSync(join(configDir, "user-panes/notes/src/server/index.ts"))).toBe(true);
    expect(existsSync(join(configDir, ".market/old-notes"))).toBe(false);
  });

  test("a declined update keeps the installed copy and lock", async () => {
    const repo = join(root, "notes-repo");
    const first = commit(repo, paneFiles("notes"));
    await installNotes(repo);
    commit(repo, { ...paneFiles("notes"), "extra.ts": "export {};\n" });
    const result = await updatePanePackage({
      configDir,
      id: "notes",
      builtinIds: BUILTINS,
      runner: RUNNER,
      confirm: () => false,
    });
    expect(result).toEqual({ updated: false, reason: "declined" });
    expect(listInstalled(configDir)[0]?.commit).toBe(first);
    expect(existsSync(join(configDir, "user-panes/notes/extra.ts"))).toBe(false);
  });

  test("update and remove only touch marketplace-installed panes", async () => {
    mkdirSync(join(configDir, "user-panes/mine"), { recursive: true });
    await expect(
      updatePanePackage({
        configDir,
        id: "mine",
        builtinIds: BUILTINS,
        runner: RUNNER,
        confirm: () => true,
      }),
    ).rejects.toThrow("was not installed from the marketplace");
    expect(() => removePanePackage(configDir, "mine")).toThrow(
      "was not installed from the marketplace",
    );
    expect(existsSync(join(configDir, "user-panes/mine"))).toBe(true);
  });

  test("remove deletes the folder and the lock entry but leaves pane data", async () => {
    const repo = join(root, "notes-repo");
    commit(repo, paneFiles("notes"));
    await installNotes(repo);
    mkdirSync(join(configDir, "data/notes"), { recursive: true });
    removePanePackage(configDir, "notes");
    expect(existsSync(join(configDir, "user-panes/notes"))).toBe(false);
    expect(listInstalled(configDir)).toEqual([]);
    expect(existsSync(join(configDir, "data/notes"))).toBe(true);
    expect(JSON.parse(readFileSync(join(configDir, "market.lock.json"), "utf8")).userPanes).toEqual(
      [],
    );
  });
});
