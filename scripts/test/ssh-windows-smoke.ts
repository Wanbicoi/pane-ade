#!/usr/bin/env bun
/**
 * Drives a server on this machine against a Windows machine reached over SSH, with the helper this
 * checkout built for windows-x64 (`bun scripts/build/host.ts windows-x64`). Needs a login that works
 * without a prompt (key auth) and a folder on the host:
 *
 *   SSH_SMOKE_DESTINATION=paneade@127.0.0.1 SSH_SMOKE_PORT=2222 SSH_SMOKE_DIR=C:/Users/paneade \
 *     SMOKE_PORT=4840 bun scripts/test/ssh-windows-smoke.ts
 *
 * Checks, in the order a person meets them: the helper is deployed to the host (the first run
 * copies it) and says hello with the build id; a workspace on the host lists its folder; a file with
 * a space and non-ASCII text is written and read back over HTTP; a PowerShell terminal prints
 * output, takes a resize and returns non-ASCII text; a text search finds a file with non-ASCII names with the helper's own ripgrep and answers wire paths; a command runs on the host (`git`); and
 * `<helper> agent-claude` answers ACP `initialize` (it needs `claude.exe` on the host's PATH, or
 * the check is skipped with a message).
 */
import { join } from "node:path";
import { z } from "zod";
import { connectSsh, readHelperBuild } from "../../packages/kernel/host/src/ssh.ts";
import { baseEnv, ctl, field, listen, PORT, withServer } from "./smoke-lib.ts";

const destination = process.env.SSH_SMOKE_DESTINATION;
const dir = process.env.SSH_SMOKE_DIR;
if (!destination || !dir) {
  throw new Error(
    "set SSH_SMOKE_DESTINATION and SSH_SMOKE_DIR (a folder on the host, as C:/Users/me)",
  );
}
const sshPort =
  process.env.SSH_SMOKE_PORT === undefined ? undefined : Number(process.env.SSH_SMOKE_PORT);
const hostConfig = {
  type: "ssh" as const,
  destination,
  ...(sshPort === undefined ? {} : { port: sshPort }),
  sshArgs: [],
};

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const build = await readHelperBuild();
expect(build !== null, "no helper build: run `bun scripts/build/host.ts windows-x64`");

// The first connection copies the helper (about 120 MB), which takes longer than a `ctl` call waits:
// do it here, so the server below finds it in place.
const work = `${dir}/pane-ade ssh smoke é`;
const setup = await connectSsh("win", hostConfig);
await setup.host.fs.mkdir(`${work}/sub ü`, { recursive: true });
setup.dispose();

await withServer(
  baseEnv,
  async () => {
    const workspace = await ctl(baseEnv, "workspace.create", { path: work, host: "win" });
    const workspaceId = field(workspace, "id");
    const listing = JSON.stringify(
      await ctl(baseEnv, "explorer.list", { workspaceId, root: work, dir: work, relative: "" }),
    );
    expect(listing.includes("sub ü"), `explorer: ${listing}`);
    console.log(`smoke ok: workspace on win at ${field(workspace, "path")}`);

    const url = (path: string) =>
      `http://127.0.0.1:${PORT}/api/file?workspace=${workspaceId}&path=${encodeURIComponent(`${work}/${path}`)}`;
    const text = "héllo 日本\r\nline two";
    const put = await fetch(url("ssh smoke é.txt"), { method: "PUT", body: text });
    expect(put.status === 204, `file write answered ${put.status}`);
    const back = await (await fetch(url("ssh smoke é.txt"))).text();
    expect(back === text, `file read gave ${JSON.stringify(back)}`);
    console.log("smoke ok: file write and read, a space and non-ASCII text");

    // Search runs the ripgrep the helper carries, so the host needs no `rg`. A hit is a wire path:
    // `/` and the drive kept, though ripgrep prints `\` on Windows.
    const hit = await fetch(url("sub ü/nön ascii.txt"), {
      method: "PUT",
      body: "first\nneedle-ssh-smoke here\n",
    });
    expect(hit.status === 204, `file write for search answered ${hit.status}`);
    const found = z
      .object({
        matches: z.array(z.object({ path: z.string(), relative: z.string(), line: z.number() })),
      })
      .parse(await ctl(baseEnv, "search.text", { workspaceId, q: "needle-ssh-smoke" }));
    const [match] = found.matches;
    expect(
      found.matches.length === 1 &&
        match?.relative === "sub ü/nön ascii.txt" &&
        match.path === `${work}/sub ü/nön ascii.txt` &&
        match.line === 2,
      `search.text answered ${JSON.stringify(found)}`,
    );
    const files = JSON.stringify(await ctl(baseEnv, "search.files", { workspaceId, q: "nön" }));
    expect(
      files.includes("sub ü/nön ascii.txt") && !files.includes("\\\\"),
      `search.files answered ${files}`,
    );
    console.log(`smoke ok: search on win with the helper's ripgrep, ${match?.path}`);

    const live = listen();
    try {
      await live.opened;
      const pane = await ctl(baseEnv, "pane.create", { type: "terminal", surfaceId: workspaceId });
      const paneId = field(pane, "id");
      await ctl(baseEnv, "terminal.start", { paneId, cols: 80, rows: 24, workspaceId });
      const type = (command: string) =>
        ctl(baseEnv, "terminal.input", { paneId, data: `${command}\r` });
      await type("echo smoke-output; (Get-Location).Path");
      await live.waitFor(paneId, /^smoke-output\s*$/m, "terminal output");
      await live.waitFor(
        paneId,
        new RegExp(`^${work.replaceAll("/", "\\\\")}`, "mi"),
        "terminal cwd",
      );
      await type("echo héllo 日本");
      await live.waitFor(paneId, /^héllo\s+日本\s*$/m, "terminal non-ASCII");
      await ctl(baseEnv, "terminal.resize", { paneId, cols: 100, rows: 30 });
      await type("[Console]::WindowWidth");
      await live.waitFor(paneId, /^100\s*$/m, "terminal resize");
      await ctl(baseEnv, "terminal.kill", { paneId });
      console.log("smoke ok: PowerShell terminal, output, cwd, non-ASCII, resize");
    } finally {
      live.close();
    }

    const git = JSON.stringify(
      await ctl(baseEnv, "explorer.gitStatus", { workspaceId, root: work, fetch: false }).catch(
        (e: unknown) => String(e),
      ),
    );
    console.log(`smoke info: git on the host answered ${git.slice(0, 120)}`);
  },
  (dataDir) => {
    const config = join(dataDir, "config.json");
    Bun.write(config, JSON.stringify({ hosts: { win: hostConfig } }));
    return ["--safe", "--config", config];
  },
);

const connection = await connectSsh("win", hostConfig);
try {
  const { host, hello } = connection;
  expect(hello.id === build?.id, `the helper says build ${hello.id}, not ${build?.id}`);
  const run = await host.exec.run("cmd.exe", ["/c", "echo", "two words"]);
  expect(
    run.stdout.trim() === '"two words"' && run.exitCode === 0,
    `command: ${JSON.stringify(run)}`,
  );
  console.log(
    `smoke ok: hello ${hello.id}, home ${host.home}, a command with an argument with a space`,
  );

  const where = await host.exec.run("where.exe", ["claude"]);
  const claude = where.stdout.split(/\r?\n/).find((line) => line.toLowerCase().endsWith(".exe"));
  if (!claude || !host.helper) {
    console.log("smoke skipped: agent-claude (no claude.exe on the host's PATH)");
  } else {
    let heard = "";
    const adapter = await host.exec.spawn({
      command: host.helper,
      args: ["agent-claude"],
      env: { CLAUDE_CODE_EXECUTABLE: claude },
      onData: (bytes) => {
        heard += new TextDecoder().decode(bytes);
      },
    });
    adapter.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } })}\n`,
    );
    for (let waited = 0; waited < 20_000 && !heard.includes('"id":1'); waited += 250)
      await Bun.sleep(250);
    await adapter.kill();
    expect(heard.includes('"agentCapabilities"'), `agent-claude said ${JSON.stringify(heard)}`);
    console.log("smoke ok: agent-claude answers ACP initialize on the host");
  }
  await host.exec.run("powershell.exe", [
    "-NoProfile",
    "-Command",
    `Remove-Item -Recurse -Force -LiteralPath '${work.replaceAll("/", "\\")}'`,
  ]);
} finally {
  connection.dispose();
}
console.log("ssh windows smoke ok");
