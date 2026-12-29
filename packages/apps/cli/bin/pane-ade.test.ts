import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VERSION } from "@pane-ade/core";
import { CONTRACT_VERSION } from "@pane-ade/sdk";

const CLI = join(import.meta.dir, "pane-ade.ts");

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-cli-"));
  writeFileSync(join(dir, "pane-ade.json"), "{}\n");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function runCli(args: string[]): Promise<CliResult> {
  // NOTE: A run inside a pane-ade terminal inherits the server's coordinates; the CLI must see none.
  const { PANE_ADE_HOST: _host, PANE_ADE_PORT: _port, ...inherited } = process.env;
  const proc = Bun.spawn([process.execPath, CLI, ...args], {
    cwd: dir,
    env: { ...inherited, HOME: dir, PANE_ADE_CONFIG: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

function expectNoStack(stderr: string): void {
  expect(stderr).not.toContain("PaneAdeError");
  expect(stderr).not.toContain("    at ");
}

describe("pane-ade user errors", () => {
  test.concurrent("an invalid id prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["new", "Bad_Id"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("pane-ade: id must be lowercase letters, digits and dashes");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("an unknown --slot prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["new", "fine", "--slot", "nope"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain('"nope" is not a built-in pane');
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("an unknown ref prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["ref", "nope"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("unknown command 'nope'");
    expectNoStack(stderr);
  }, 20_000);
});

describe("pane-ade flags", () => {
  test.concurrent("--version prints the version and exits cleanly", async () => {
    const { exitCode, stdout } = await runCli(["--version"]);

    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(VERSION);
  }, 20_000);

  test.concurrent("--help prints the usage and exits cleanly", async () => {
    const { exitCode, stdout } = await runCli(["--help"]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("Usage: pane-ade");
    expect(stdout).toContain("market");
  }, 20_000);

  test.concurrent("a command's help lists only its own flags", async () => {
    const { exitCode, stdout } = await runCli(["market", "install", "--help"]);

    expect(exitCode).toBe(0);
    expect(stdout).toContain("--index");
    expect(stdout).toContain("--yes");
    expect(stdout).not.toContain("--safe");
  }, 20_000);

  test.concurrent("a flag of another command is rejected", async () => {
    const { exitCode, stderr } = await runCli(["new", "fine", "--index", "x"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("unknown option '--index'");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("an unknown flag prints the parser message and where help is", async () => {
    const { exitCode, stderr } = await runCli(["--nope"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("unknown option '--nope'");
    expect(stderr).toContain("--help");
  }, 20_000);
});

describe("pane-ade commands", () => {
  test.concurrent("an unknown command prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["bogus"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain('unknown command "bogus"');
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("new without an id names the missing argument and no stack", async () => {
    const { exitCode, stderr } = await runCli(["new"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("missing required argument 'id'");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("check-contract without an id names the missing argument and no stack", async () => {
    const { exitCode, stderr } = await runCli(["check-contract"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("missing required argument 'pane-id'");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("market without a subcommand prints its usage and no stack", async () => {
    const { exitCode, stderr } = await runCli(["market"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("Usage: pane-ade market");
    expect(stderr).toContain("install [options] <id>");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("market without an index prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["market", "search", "x"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("no marketplace index");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("user-panes lists a refused pane and a refused replacement with the reason", async () => {
    const config = join(dir, "refused");
    mkdirSync(config);
    const file = join(config, "config.json");
    writeFileSync(file, JSON.stringify({ userPanes: { slots: { explorer: "xplorer" } } }));
    await runCli(["new", "future", "-c", file]);
    await runCli(["new", "xplorer", "--slot", "explorer", "-c", file]);
    // The scaffold declares the contract this pane-ade provides.
    const provides = `${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`;
    const newer = `${CONTRACT_VERSION.major + 1}.0`;
    for (const id of ["future", "xplorer"]) {
      const manifest = join(config, "user-panes", id, "package.json");
      writeFileSync(
        manifest,
        readFileSync(manifest, "utf8").replace(`"${provides}"`, `"${newer}"`),
      );
    }

    const { exitCode, stdout } = await runCli(["user-panes", "-c", file]);

    const reason = `needs pane contract ${newer}, this pane-ade provides ${provides}: update pane-ade`;
    expect(exitCode).toBe(0);
    expect(stdout).toContain(`future  [refused]   ${reason}`);
    expect(stdout).toContain(`explorer   (xplorer is refused: ${reason}; the built-in stays)`);
  }, 60_000);
});

describe("pane-ade bun", () => {
  test.concurrent("runs the bun CLI with every argument, flags included", async () => {
    const { exitCode, stdout } = await runCli(["bun", "--version"]);

    expect(exitCode).toBe(0);
    expect(stdout.trim()).toBe(Bun.version);
  }, 20_000);

  test.concurrent("returns bun's exit code", async () => {
    const { exitCode } = await runCli(["bun", "-e", "process.exit(7)"]);

    expect(exitCode).toBe(7);
  }, 20_000);
});

describe("pane-ade config errors", () => {
  test.concurrent("a missing config file prints a plain message and no stack", async () => {
    const { exitCode, stderr } = await runCli(["--config", join(dir, "missing.json")]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("config file not found");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("an unparsable config file prints a plain message and no stack", async () => {
    const path = join(dir, "broken.json");
    writeFileSync(path, "{ nope");
    try {
      const { exitCode, stderr } = await runCli(["--config", path]);

      expect(exitCode).toBe(1);
      expect(stderr).toContain("invalid config file");
      expectNoStack(stderr);
    } finally {
      rmSync(path, { force: true });
    }
  }, 20_000);
});

describe("pane-ade ref icons", () => {
  test.concurrent("lists the built-in icon names, one per line", async () => {
    const { exitCode, stdout } = await runCli(["ref", "icons"]);

    expect(exitCode).toBe(0);
    const names = stdout.trim().split("\n");
    expect(names).toContain("plus");
    expect(names).toContain("sticky-note");
    expect(names).not.toContain("inbox");
    expect(names).toEqual([...names].sort());
  }, 20_000);
});

describe("pane-ade ctl", () => {
  test.concurrent("ctl with no verb prints its usage", async () => {
    const { exitCode, stderr } = await runCli(["ctl"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("procedures [options] [prefix]");
    expect(stderr).toContain("call [options] <path> [json]");
  }, 20_000);

  test.concurrent("the removed per-pane verbs are unknown", async () => {
    const { exitCode, stderr } = await runCli(["ctl", "open", "terminal"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("unknown command 'open'");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("call without a path prints its usage and no stack", async () => {
    const { exitCode, stderr } = await runCli(["ctl", "call"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("missing required argument 'path'");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("call with broken JSON says so before it contacts the server", async () => {
    const { exitCode, stderr } = await runCli(["ctl", "call", "pane.create", "{nope"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("the input is not valid JSON");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("--port before the verb reaches the call", async () => {
    const { exitCode, stderr } = await runCli(["ctl", "--port", "1", "procedures"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("no pane-ade server at http://127.0.0.1:1");
  }, 20_000);

  test.concurrent("--url before the verb reaches the call", async () => {
    const { stderr } = await runCli(["ctl", "--url", "http://127.0.0.1:1", "call", "pane.list"]);

    expect(stderr).toContain("no pane-ade server at http://127.0.0.1:1");
    expectNoStack(stderr);
  }, 20_000);

  test.concurrent("a dead port names the server it could not reach", async () => {
    const { exitCode, stderr } = await runCli(["ctl", "procedures", "--port", "1"]);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("no pane-ade server at http://127.0.0.1:1");
    expectNoStack(stderr);
  }, 20_000);
});
