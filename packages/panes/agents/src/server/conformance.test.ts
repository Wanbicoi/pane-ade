import { describe, expect, test } from "bun:test";
import {
  localEndpoint,
  remoteService,
  runConformance,
  serializingEndpoint,
} from "@pane-ade/sdk/server";
import { agentsConformance } from "../conformance/index.ts";
import { AGENTS_CONTRACT, type AgentsService } from "../shared/contract/index.ts";
import { AgentService } from "./service.ts";
import { openAgentStorage } from "./storage.ts";

const failures = (results: Awaited<ReturnType<typeof runConformance>>) =>
  results.flatMap((result) => (result.ok ? [] : [`${result.name}: ${result.error}`])).join("\n");

async function service(): Promise<AgentService> {
  const agents = new AgentService(await openAgentStorage(":memory:"));
  await agents.init();
  return agents;
}

describe("agents conformance", () => {
  test("the built-in passes the suite directly", async () => {
    expect(failures(await runConformance(agentsConformance, await service()))).toBe("");
  });

  test("the built-in passes through the serialized wire path", async () => {
    const client = remoteService<AgentsService>(
      AGENTS_CONTRACT,
      serializingEndpoint(localEndpoint(AGENTS_CONTRACT, await service())),
    );
    expect(failures(await runConformance(agentsConformance, client))).toBe("");
  });

  test("a provider that never notifies fails the suite", async () => {
    const real = await service();
    const mute: AgentsService = {
      list: () => real.list(),
      onChange: () => () => {},
      handleReport: (pane, report) => real.handleReport(pane, report),
      handlePrompt: (pane) => real.handlePrompt(pane),
      handleReset: (pane) => real.handleReset(pane),
      handleExit: (pane) => real.handleExit(pane),
    };
    expect((await runConformance(agentsConformance, mute)).some((result) => !result.ok)).toBe(true);
  });
});
