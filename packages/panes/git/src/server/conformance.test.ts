import { describe, expect, test } from "bun:test";
import {
  localEndpoint,
  remoteService,
  runConformance,
  serializingEndpoint,
} from "@pane-ade/sdk/server";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import { gitConformance } from "../conformance/index.ts";
import { GIT_CONTRACT, type GitService } from "../shared/contract/index.ts";
import { createGitService } from "./service.ts";

/** The service under test runs git on this machine, the only host the suite names. */
const localOnly = async () => createLocalHost();

function report(results: Awaited<ReturnType<typeof runConformance>>): string {
  return results
    .flatMap((result) => (result.ok ? [] : [`${result.name}: ${result.error}`]))
    .join("\n");
}

describe("git conformance", () => {
  test("the built-in passes the suite directly", async () => {
    const results = await runConformance(gitConformance, createGitService(localOnly));
    expect(report(results)).toBe("");
    expect(results.length).toBeGreaterThan(5);
  }, 60_000);

  test("the built-in passes through the serialized wire path", async () => {
    const client = remoteService<GitService>(
      GIT_CONTRACT,
      serializingEndpoint(localEndpoint(GIT_CONTRACT, createGitService(localOnly))),
    );
    const results = await runConformance(gitConformance, client);
    expect(report(results)).toBe("");
  }, 60_000);

  test("a provider that violates behavior fails the suite", async () => {
    const broken: GitService = {
      ...createGitService(localOnly),
      listChanges: async () => ({ repo: true, changes: [], truncated: false }),
    };
    const results = await runConformance(gitConformance, broken);
    expect(results.some((result) => !result.ok)).toBe(true);
  }, 60_000);
});
