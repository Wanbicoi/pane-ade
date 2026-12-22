/**
 * Drives a compiled pane-ade binary: the program `PANE_ADE_BIN` names, which `scripts/build/binary.ts`
 * builds. It boots, serves the embedded client, starts its six built-in children, runs a terminal
 * in each shell and a ripgrep search, loads the example user panes from a folder, and answers
 * an agent adapter's ACP `initialize`. Exits non-zero on the first failing step.
 *
 *   PANE_ADE_BIN=<binary> PANE_ADE_EXAMPLES=<docs/examples/user-panes> bun scripts/test/binary-smoke.ts
 *
 * The binary needs nothing of the repo. To show that, run this script as a compiled program
 * too (`bun build --compile scripts/test/binary-smoke.ts`) with the repo hidden, and set
 * `PANE_ADE_REPO_HIDDEN` to the repo folder: the script refuses to start if it is still visible.
 * On Linux `unshare -rm` can bind an empty folder over the repo for the run.
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  baseEnv,
  checkSearch,
  checkShell,
  ctl,
  field,
  PORT,
  PROGRAM,
  shells,
  withServer,
} from "./smoke-lib.ts";

const EXAMPLES = process.env.PANE_ADE_EXAMPLES ?? "";
const HIDDEN = process.env.PANE_ADE_REPO_HIDDEN;
const ORIGIN = `http://127.0.0.1:${PORT}`;

function expect(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

/** The embedded client answers as the browser asks: the shell, a deep route, a hashed asset, a missing file. */
async function checkClient(): Promise<void> {
  await withServer(baseEnv, async () => {
    const page = await fetch(`${ORIGIN}/`);
    const html = await page.text();
    expect(page.status === 200 && html.includes("<div id="), `GET / gave ${page.status}`);
    const deep = await fetch(`${ORIGIN}/workspace/w1/pane/p2`);
    expect(deep.status === 200 && (await deep.text()) === html, "a deep route is not the shell");
    const asset = /\/assets\/index-[^"]+\.js/.exec(html)?.[0] ?? "";
    expect(asset !== "", "the shell names no script");
    const script = await fetch(`${ORIGIN}${asset}`, { headers: { "accept-encoding": "gzip" } });
    expect(script.status === 200, `GET ${asset} gave ${script.status}`);
    expect(
      script.headers.get("cache-control") === "public, max-age=31536000, immutable",
      `${asset} is not immutable: ${script.headers.get("cache-control")}`,
    );
    expect(script.headers.get("content-encoding") === "gzip", `${asset} is not gzip`);
    expect((await script.arrayBuffer()).byteLength > 100_000, `${asset} is too small`);
    const missing = await fetch(`${ORIGIN}/assets/missing.js`);
    expect(missing.status === 404, `a missing asset gave ${missing.status}`);
    console.log(`smoke ok: client / , deep route, ${asset} immutable gzip, missing 404`);
  });
}

/** Each built-in child answers a call of its service, so each started from the binary. */
async function checkChildren(): Promise<void> {
  await withServer(
    baseEnv,
    async (dataDir) => {
      const root = join(dataDir, "repo");
      mkdirSync(root, { recursive: true });
      writeFileSync(join(root, "a.txt"), "hi\n");
      Bun.spawnSync(["git", "init", "-q", root]);
      const workspaceId = field(await ctl(baseEnv, "workspace.create", { path: root }), "id");
      const calls: [string, unknown, RegExp][] = [
        ["agents.list", {}, /^\[\]$/],
        ["terminal.list", {}, /^\[\]$/],
        ["git.listChanges", { workspaceId, root }, /a\.txt/],
        ["search.files", { workspaceId, q: "a" }, /a\.txt/],
        ["explorer.gitStatus", { workspaceId, root, fetch: false }, /./],
      ];
      for (const [path, input, answer] of calls) {
        const text = JSON.stringify(await ctl(baseEnv, path, input));
        expect(answer.test(text), `${path} answered ${text}`);
      }
      const acp = await ctl(baseEnv, "acp.listSessions", { paneId: "none" }).catch(String);
      expect(/no agent session/.test(String(acp)), `acp answered ${String(acp)}`);
      console.log("smoke ok: the six built-in children answer");
    },
    () => ["--safe"],
  );
}

/** The example user panes load from the config folder with the repo out of reach. */
async function checkUserPanes(): Promise<void> {
  expect(EXAMPLES !== "", "PANE_ADE_EXAMPLES names no folder");
  await withServer(
    baseEnv,
    async (dataDir) => {
      const root = join(dataDir, "repo");
      mkdirSync(root, { recursive: true });
      const workspaceId = field(await ctl(baseEnv, "workspace.create", { path: root }), "id");
      const todo = field(await ctl(baseEnv, "pane.create", { type: "todo" }), "id");
      await ctl(baseEnv, "userPane.invoke", {
        paneId: todo,
        method: "create",
        params: { title: "from-the-binary" },
      });
      const listed = JSON.stringify(
        await ctl(baseEnv, "userPane.invoke", { paneId: todo, method: "list", params: {} }),
      );
      expect(listed.includes("from-the-binary"), `todo.list answered ${listed}`);
      const tasks = field(await ctl(baseEnv, "pane.create", { type: "tasks" }), "id");
      await ctl(baseEnv, "userPane.invoke", {
        paneId: tasks,
        method: "list",
        params: { workspaceId },
      });
      for (const id of ["todo", "tasks"]) {
        const client = await fetch(`${ORIGIN}/api/user-panes/${id}/client.js`);
        const code = await client.text();
        expect(
          client.status === 200 && code.length > 1000,
          `${id} client.js gave ${client.status}`,
        );
      }
      const modules = join(dataDir, "node_modules");
      for (const types of [
        join("@pane-ade", "sdk", "src", "server", "index.ts"),
        join("kysely", "dist", "esm", "index.d.ts"),
        join("@pane-ade", "contracts", "terminal.ts"),
        join("@pane-ade", "contract-sources", "terminal.ts"),
        join("@pane-ade", "panes-terminal", "src", "shared", "contract", "index.ts"),
      ]) {
        expect(existsSync(join(modules, types)), `no types written to ${join(modules, types)}`);
      }
      console.log("smoke ok: user panes todo and tasks (server child, client bundle, types)");
    },
    (dataDir) => {
      for (const id of ["todo", "tasks"]) {
        cpSync(join(EXAMPLES, id), join(dataDir, "user-panes", id), { recursive: true });
      }
      writeFileSync(join(dataDir, "config.json"), "{}");
      return ["--config", join(dataDir, "config.json")];
    },
  );
}

/**
 * A compiled program's runtime cannot resolve a package whose entry sits in a subfolder, from a
 * file on disk (Bun 1.4 and 1.5). A pane whose shared code imports such a package must still load.
 */
async function checkSubfolderEntry(): Promise<void> {
  await withServer(
    baseEnv,
    async () => {
      const report = z
        .object({
          panes: z.array(
            z.object({ id: z.string(), loaded: z.boolean(), errors: z.array(z.string()) }),
          ),
        })
        .parse(await ctl(baseEnv, "doctor.report", {}));
      const pane = report.panes.find((p) => p.id === "subfolder");
      expect(pane?.loaded === true, `subfolder pane did not load: ${JSON.stringify(pane)}`);
      console.log("smoke ok: a pane whose shared code imports a subfolder-entry package loads");
    },
    (dataDir) => {
      const pane = join(dataDir, "user-panes", "subfolder");
      const dep = join(pane, "node_modules", "smoke-subfolder");
      mkdirSync(join(dep, "lib"), { recursive: true });
      mkdirSync(join(pane, "src", "shared"), { recursive: true });
      writeFileSync(
        join(dep, "package.json"),
        JSON.stringify({
          name: "smoke-subfolder",
          version: "1.0.0",
          type: "module",
          main: "./lib/index.js",
        }),
      );
      writeFileSync(join(dep, "lib", "index.js"), 'export const value = "subfolder";\n');
      writeFileSync(
        join(pane, "package.json"),
        JSON.stringify({
          name: "pane-ade-pane-subfolder",
          version: "0.1.0",
          private: true,
          type: "module",
          "pane-ade": { id: "subfolder", contract: "2.0", capabilities: [] },
        }),
      );
      writeFileSync(
        join(pane, "src", "shared", "index.ts"),
        [
          'import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";',
          'import { value } from "smoke-subfolder";',
          "export const probe = value;",
          "export const manifest = {",
          '  id: "subfolder",',
          '  version: "0.1.0",',
          "  contract: CONTRACT_VERSION,",
          '  panes: { subfolder: emptyPaneDefinition("subfolder", { singleton: true }) },',
          "  commands: [],",
          "} as const satisfies PaneManifest;",
          "",
        ].join("\n"),
      );
      writeFileSync(join(dataDir, "config.json"), "{}");
      return ["--config", join(dataDir, "config.json")];
    },
  );
}

const initialized = z.object({
  id: z.literal(1),
  result: z.object({ agentCapabilities: z.unknown() }),
});

/** The Claude adapter, a command of the binary, answers ACP's `initialize`. */
async function checkClaudeAdapter(): Promise<void> {
  const adapter = Bun.spawn({
    cmd: [...PROGRAM, "agent-claude"],
    env: baseEnv,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  });
  try {
    adapter.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } })}\n`,
    );
    await adapter.stdin.flush();
    const reader = adapter.stdout.getReader();
    const decoder = new TextDecoder();
    let heard = "";
    const silence = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("agent-claude said nothing in 20 s")), 20_000).unref();
    });
    while (true) {
      const next = await Promise.race([reader.read(), silence]);
      if (next.done) break;
      heard += decoder.decode(next.value, { stream: true });
      const line = heard.split("\n").find((each) => each.includes('"id":1'));
      if (line !== undefined) {
        expect(initialized.safeParse(JSON.parse(line)).success, `agent-claude said ${line}`);
        console.log("smoke ok: agent-claude answers ACP initialize");
        return;
      }
    }
    throw new Error(`agent-claude did not answer initialize: ${heard}`);
  } finally {
    adapter.kill();
  }
}

if (HIDDEN !== undefined) {
  expect(!existsSync(join(HIDDEN, "package.json")), `${HIDDEN} is still visible: hide the repo`);
}
// One after another: every server listens on the same port.
await checkClient();
await checkChildren();
for (const shell of shells) await checkShell(shell);
await checkSearch();
await checkUserPanes();
await checkSubfolderEntry();
await checkClaudeAdapter();
console.log("smoke ok");
