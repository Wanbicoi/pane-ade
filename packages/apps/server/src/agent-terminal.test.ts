import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

interface Terminal {
  start(
    paneId: string,
    opts: { cwd: string; argv: string[]; cols: number; rows: number },
  ): Promise<unknown>;
  write(paneId: string, data: string): Promise<void>;
  kill(paneId: string): Promise<void>;
}
interface AgentRecord {
  paneId: string;
  state: string;
}

interface Agents {
  list(): Promise<AgentRecord[]>;
  onChange(listener: (agents: AgentRecord[]) => void): () => void;
}

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-agent-terminal-")));
  writeFileSync(join(dir, "config.json"), "{}");
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

function waitForRecord(
  agents: Agents,
  predicate: (agents: AgentRecord[]) => boolean,
): Promise<void> {
  return new Promise((resolve) => {
    let off = (): void => {};
    off = agents.onChange((list) => {
      if (!predicate(list)) return;
      off();
      resolve();
    });
  });
}

describe("terminal reports reach the agents process", () => {
  test.skipIf(process.platform === "win32")(
    "a report becomes an agent record and the exit drops the transient one",
    async () => {
      const config = loadPaneAdeConfig({
        path: join(dir, "config.json"),
        overrides: { database: join(dir, "pane-ade.db") },
      });
      const configService = new ConfigService({ initial: config, reload: { load: () => config } });
      services = await createServices(configService);
      const terminal = services.registry.get({ id: "terminal" }) as Terminal;
      const agents = services.registry.get({ id: "agents" }) as Agents;
      const forPane = async () => (await agents.list()).filter((r) => r.paneId === "e2e-pane");
      let recorded = false;
      const working = waitForRecord(agents, (list) =>
        list.some((record) => record.paneId === "e2e-pane" && record.state === "working"),
      ).then(() => {
        recorded = true;
      });

      // NOTE: Each input line makes the shell report again. Events emitted before the agents
      // process has subscribed are lost, and how long that takes depends on machine
      // load, so report until one lands rather than for a fixed number of attempts.
      await terminal.start("e2e-pane", {
        cwd: dir,
        argv: [
          "sh",
          "-c",
          "while read line; do printf '\\033]7501;state=working:id=job\\007'; done",
        ],
        cols: 80,
        rows: 24,
      });
      while (!recorded) {
        await terminal.write("e2e-pane", "\n");
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      await working;

      const dropped = waitForRecord(
        agents,
        (list) => list.filter((record) => record.paneId === "e2e-pane").length === 0,
      );
      await terminal.kill("e2e-pane");
      await dropped;
      expect(await forPane()).toEqual([]);
    },
    60_000,
  );
});
