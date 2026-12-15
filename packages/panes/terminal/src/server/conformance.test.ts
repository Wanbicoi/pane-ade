import { describe, expect, test } from "bun:test";
import {
  createLocalHost,
  localEndpoint,
  remoteService,
  runConformance,
  serializingEndpoint,
} from "@pane-ade/sdk/server";
import { terminalConformance } from "../conformance/index.ts";
import { TERMINAL_CONTRACT, type TerminalService } from "../shared/contract/index.ts";
import { TerminalManager } from "./manager.ts";
import { openTerminalStorage } from "./storage.ts";

const failures = (results: Awaited<ReturnType<typeof runConformance>>) =>
  results.flatMap((result) => (result.ok ? [] : [`${result.name}: ${result.error}`])).join("\n");

async function manager(coalesce?: false): Promise<TerminalManager> {
  return new TerminalManager(
    await openTerminalStorage(":memory:"),
    { shell: () => null },
    coalesce,
    { now: Date.now, hostFor: async () => createLocalHost() },
  );
}

describe("terminal conformance", () => {
  test.skipIf(process.platform === "win32")(
    "the built-in passes the suite directly",
    async () => {
      const terminals = await manager();
      try {
        expect(failures(await runConformance(terminalConformance, terminals))).toBe("");
      } finally {
        terminals.closeAll();
      }
    },
    60_000,
  );

  test.skipIf(process.platform === "win32")(
    "the built-in passes through the serialized wire path",
    async () => {
      const terminals = await manager();
      try {
        const client = remoteService<TerminalService>(
          TERMINAL_CONTRACT,
          serializingEndpoint(localEndpoint(TERMINAL_CONTRACT, terminals)),
        );
        expect(failures(await runConformance(terminalConformance, client))).toBe("");
      } finally {
        terminals.closeAll();
      }
    },
    60_000,
  );

  test.skipIf(process.platform === "win32")(
    "the unbatched terminal passes too, so coalescing changes no observable rule",
    async () => {
      const terminals = await manager(false);
      try {
        expect(failures(await runConformance(terminalConformance, terminals))).toBe("");
      } finally {
        terminals.closeAll();
      }
    },
    60_000,
  );
});
