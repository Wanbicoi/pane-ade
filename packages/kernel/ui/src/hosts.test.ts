import { describe, expect, test } from "bun:test";
import { setActiveClient } from "./active.ts";
import { createUiClient } from "./client.ts";
import { defaultHostName, hostChoices } from "./hosts.ts";
import { seedClientState } from "./seed-store.ts";

function useConfig(sections: Record<string, unknown>): void {
  setActiveClient(createUiClient());
  seedClientState({
    config: { keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} }, sections },
  });
}

describe("hostChoices", () => {
  test("with no hosts configured only local is offered, so the picker is skipped", () => {
    useConfig({});
    expect(hostChoices().map((choice) => choice.name)).toEqual(["local"]);
    expect(defaultHostName()).toBe("local");
  });

  test("lists local and each configured host, with the default first", () => {
    useConfig({
      hosts: { devbox: { type: "ssh", destination: "me@devbox" } },
      workspace: { defaultHost: "devbox" },
    });
    expect(hostChoices()).toEqual([
      { name: "devbox", where: "me@devbox", isDefault: true },
      { name: "local", where: "this machine, as your own user", isDefault: false },
    ]);
  });

  test("a default that names no known host is listed, marked, so a misspelling shows", () => {
    useConfig({ workspace: { defaultHost: "devbxo" } });
    expect(hostChoices()).toEqual([
      { name: "devbxo", where: "not defined in hosts", isDefault: true },
      { name: "local", where: "this machine, as your own user", isDefault: false },
    ]);
  });
});
