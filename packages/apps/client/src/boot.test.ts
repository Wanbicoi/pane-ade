import { describe, expect, test } from "bun:test";
import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { createClientRuntime, createUiClient, type UiClient } from "@pane-ade/ui/host";
import { fakeTrpc } from "@pane-ade/ui/test-support";
import { z } from "zod";
import { boot } from "./boot.ts";

function offline(): UiClient {
  const client = createUiClient();
  client.trpc = fakeTrpc({ query: () => ({ stops: [], current: null }) }).client;
  return client;
}

const view = {
  icon: "puzzle",
  title: () => "demo",
  View: () => null,
};

function manifest(id: string, paneType: string, commands: string[] = []): ClientManifest {
  return {
    id,
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    panes: { [paneType]: { type: paneType, defaultConfig: {}, configSchema: z.object({}) } },
    commands: commands.map((command) => ({ id: command, title: command, group: "demo" })),
  };
}

describe("client command composition", () => {
  test("metadata and handlers cover exactly the same command ids", async () => {
    const runtime = await boot(offline());
    const metadata = new Set(runtime.commandMeta.map((command) => command.id));
    const handlers = new Set(Object.keys(runtime.commands));

    expect([...metadata].filter((id) => !handlers.has(id)).sort()).toEqual([]);
    expect([...handlers].filter((id) => !metadata.has(id)).sort()).toEqual([]);
  });

  test("every registered pane type has a view", async () => {
    const runtime = await boot(offline());
    expect(Object.keys(runtime.panes).sort()).toEqual(Object.keys(BUILTIN_CATALOG.panes).sort());
  });
});

describe("client pane ownership", () => {
  test("rejects a view for a pane declared by another pane", () => {
    const owner: ClientManifest = {
      ...manifest("owner", "alpha"),
      views: { alpha: view },
    };
    const intruder: ClientManifest = {
      ...manifest("intruder", "beta"),
      views: { alpha: view },
    };
    expect(() => createClientRuntime([owner, intruder])).toThrow(/owned by "owner"/);
  });

  test("rejects a command handler owned by another pane", () => {
    const owner: ClientManifest = {
      ...manifest("owner", "alpha", ["demo.command"]),
      commandHandlers: { "demo.command": () => {} },
    };
    const intruder: ClientManifest = {
      ...manifest("intruder", "beta"),
      commandHandlers: { "demo.command": () => {} },
    };
    expect(() => createClientRuntime([owner, intruder])).toThrow(/owned by "owner"/);
  });

  test("rejects a handler for an unknown command", () => {
    const pane: ClientManifest = {
      ...manifest("demo", "alpha"),
      commandHandlers: { "demo.unknown": () => {} },
    };
    expect(() => createClientRuntime([pane])).toThrow(/unknown command/);
  });
});
