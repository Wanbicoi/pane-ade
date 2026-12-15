import { describe, expect, test } from "bun:test";
import {
  createLocalHost,
  localEndpoint,
  remoteService,
  runConformance,
  serializingEndpoint,
} from "@pane-ade/sdk/server";
import { explorerConformance } from "../conformance/index.ts";
import { EXPLORER_CONTRACT, type ExplorerWatchService } from "../shared/contract/index.ts";
import { ExplorerWatcher } from "./watcher.ts";

const localHosts = async () => createLocalHost();

const failures = (results: Awaited<ReturnType<typeof runConformance>>) =>
  results.flatMap((result) => (result.ok ? [] : [`${result.name}: ${result.error}`])).join("\n");

describe("explorer watcher conformance", () => {
  test("the built-in passes the suite directly", async () => {
    const watcher = new ExplorerWatcher(localHosts);
    try {
      expect(failures(await runConformance(explorerConformance, watcher))).toBe("");
    } finally {
      await watcher.dispose();
    }
  }, 30_000);

  test("the built-in passes through the serialized wire path", async () => {
    const watcher = new ExplorerWatcher(localHosts);
    try {
      const client = remoteService<ExplorerWatchService>(
        EXPLORER_CONTRACT,
        serializingEndpoint(localEndpoint(EXPLORER_CONTRACT, watcher)),
      );
      expect(failures(await runConformance(explorerConformance, client))).toBe("");
    } finally {
      await watcher.dispose();
    }
  }, 30_000);

  test("a watcher that never reports fails the suite", async () => {
    const silent: ExplorerWatchService = {
      setPane: async () => {},
      forgetPane: async () => {},
      onChange: () => () => {},
    };
    expect((await runConformance(explorerConformance, silent)).some((r) => !r.ok)).toBe(true);
  }, 30_000);
});
