import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "pathe";
import type { CommandRegistry } from "./commands.ts";
import {
  type ConfigSection,
  type LoadConfigOptions,
  loadConfig,
  localConfigPath,
  readRawConfig,
} from "./config.ts";
import { PaneAdeError } from "./errors.ts";
import type { KeyBindingInput } from "./keymap.ts";

const commands: CommandRegistry = {
  commands: [],
  isCommandId: () => true,
  validateArgs: () => {},
};

const demoSection: ConfigSection = {
  key: "demo",
  parse: (raw) =>
    raw === undefined
      ? { on: true }
      : typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? { on: (raw as { on?: unknown }).on === true }
        : null,
};

let dir: string;

function write(name: string, value: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  return path;
}

function load({ env, ...extra }: Partial<LoadConfigOptions> = {}) {
  return loadConfig({
    commands,
    cwd: dir,
    ...extra,
    env: { PANE_ADE_CONFIG: join(dir, "pane-ade.json"), ...env },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-config-"));
  write("pane-ade.json", {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("config resolution", () => {
  test("explicit path wins over PANE_ADE_CONFIG", () => {
    const envConfig = write("env.json", { port: 2222 });
    const explicit = write("explicit.json", { port: 3333 });

    expect(load({ path: explicit, env: { PANE_ADE_CONFIG: envConfig } }).port).toBe(3333);
  });

  test("a pane-ade.json in the working directory is not the config", () => {
    const inCwd = write("pane-ade.json", { port: 1111 });

    expect(readRawConfig({ cwd: dir, env: {} }).path).not.toBe(inCwd);
  });

  test("the config folder is the home one, never the working directory", () => {
    // Holds with or without a config file there: with none, the folder is still the home one.
    expect(readRawConfig({ cwd: dir, env: {} }).dir).toBe(join(homedir(), ".config/pane-ade"));
  });

  test("the first existing file wins even when it is empty", () => {
    const envConfig = write("env.json", { port: 2222 });
    const explicit = write("empty.json", {});

    expect(load({ path: explicit, env: { PANE_ADE_CONFIG: envConfig } }).port).toBe(4780);
  });

  test("an explicit path that does not exist is an error", () => {
    expect(() => load({ path: join(dir, "missing.json") })).toThrow(PaneAdeError);
    expect(() => load({ path: join(dir, "missing.json") })).toThrow(/not found/);
  });

  test("a relative explicit path resolves against cwd", () => {
    write("explicit.json", { port: 3333 });
    expect(load({ path: "explicit.json" }).port).toBe(3333);
  });

  test("environment variables beat files", () => {
    write("pane-ade.json", { port: 1111 });
    expect(load({ env: { PANE_ADE_PORT: "6000" } }).port).toBe(6000);
  });

  test("CLI overrides beat files and environment", () => {
    const explicit = write("explicit.json", { port: 1111 });
    expect(
      load({ path: explicit, env: { PANE_ADE_PORT: "5000" }, overrides: { port: "5001" } }).port,
    ).toBe(5001);
  });

  test("rejects an invalid PANE_ADE_PORT", () => {
    expect(() => load({ env: { PANE_ADE_PORT: "abc" } })).toThrow(PaneAdeError);
    expect(() => load({ env: { PANE_ADE_PORT: "0" } })).toThrow(
      'invalid port "0": expected an integer from 1 to 65535',
    );
  });

  test("rejects an invalid --port override", () => {
    expect(() => load({ overrides: { port: "70000" } })).toThrow(
      'invalid port "70000": expected an integer from 1 to 65535',
    );
  });
});

describe("config validation", () => {
  test("rejects non-object JSON", () => {
    for (const raw of ["null", "[]", '"text"', "42", "true"]) {
      const path = write(`bad-${encodeURIComponent(raw)}.json`, raw);
      expect(() => load({ path })).toThrow(/expected a JSON object/);
    }
  });

  test("rejects malformed JSON", () => {
    const path = write("broken.json", "{");
    expect(() => load({ path })).toThrow(/invalid config file/);
  });

  test("rejects unknown root keys", () => {
    const path = write("unknown.json", { nope: true });
    expect(() => load({ path })).toThrow(/unknown config key "nope"/);
  });

  test("allowedOrigins is empty by default", () => {
    expect(load().allowedOrigins).toEqual([]);
  });

  test("accepts exact http and https origins in allowedOrigins", () => {
    const origins = ["http://10.0.0.23:4780", "https://machine.tailnet.ts.net"];
    const path = write("origins.json", { allowedOrigins: origins });
    expect(load({ path }).allowedOrigins).toEqual(origins);
  });

  test.each([
    "*",
    "10.0.0.23:4780",
    "ftp://10.0.0.23:4780",
    "https://10.0.0.23:4780/",
    "http://10.0.0.23:4780/app",
    "http://*.local:4780",
  ])("rejects %s in allowedOrigins", (origin) => {
    const path = write("origins.json", { allowedOrigins: [origin] });
    expect(() => load({ path })).toThrow(/allowedOrigins/);
  });
});

describe("local config", () => {
  test("localConfigPath is pane-ade.local.json in the config folder", () => {
    expect(localConfigPath("/etc/pane-ade")).toBe("/etc/pane-ade/pane-ade.local.json");
  });

  test("a missing local file changes nothing", () => {
    write("pane-ade.json", { port: 1111 });
    expect(load().port).toBe(1111);
  });

  test("a local value beats the config file's", () => {
    write("pane-ade.json", { port: 1111, host: "127.0.0.1" });
    write("pane-ade.local.json", { host: "0.0.0.0" });
    const config = load();
    expect(config.host).toBe("0.0.0.0");
    expect(config.port).toBe(1111);
  });

  test("objects merge key by key and arrays are replaced", () => {
    write("pane-ade.json", { demo: { on: true, extra: 1 }, allowedOrigins: ["http://a:1"] });
    write("pane-ade.local.json", { demo: { on: false }, allowedOrigins: ["http://b:2"] });
    const config = load({ sections: { demo: { ...demoSection, parse: (raw) => raw } } });
    expect(config.sections.demo).toEqual({ on: false, extra: 1 });
    expect(config.allowedOrigins).toEqual(["http://b:2"]);
  });

  test("the local file is read from the folder of the file in use", () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "pane-ade-config-other-"));
    try {
      writeFileSync(join(elsewhere, "main.json"), JSON.stringify({ port: 2222 }));
      writeFileSync(join(elsewhere, "pane-ade.local.json"), JSON.stringify({ port: 3333 }));
      write("pane-ade.local.json", { port: 4444 });
      expect(load({ path: join(elsewhere, "main.json") }).port).toBe(3333);
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  test("the path stays the config file's, not the local file's", () => {
    const base = write("pane-ade.json", {});
    write("pane-ade.local.json", { port: 1111 });
    expect(readRawConfig({ cwd: dir, env: { PANE_ADE_CONFIG: base } }).path).toBe(base);
  });

  test("a local file passed as the config file does not merge onto itself", () => {
    const local = write("pane-ade.local.json", { port: 1111 });
    expect(load({ path: local }).port).toBe(1111);
  });

  test("local keys are validated like the config file's", () => {
    write("pane-ade.local.json", { nope: true });
    expect(() => load()).toThrow(/unknown config key "nope"/);
  });

  test("an invalid local file is an error naming that file", () => {
    write("pane-ade.local.json", "{");
    expect(() => load()).toThrow(/pane-ade\.local\.json/);
  });

  test("environment variables and CLI overrides still beat the local file", () => {
    write("pane-ade.local.json", { port: 1111 });
    expect(load({ env: { PANE_ADE_PORT: "2222" } }).port).toBe(2222);
    expect(load({ env: { PANE_ADE_PORT: "2222" }, overrides: { port: "3333" } }).port).toBe(3333);
  });

  test("keys that would reach the prototype are ignored", () => {
    write("pane-ade.local.json", '{"__proto__": {"polluted": true}, "port": 1111}');
    expect(load().port).toBe(1111);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("workspace config", () => {
  const layer = (raw: Record<string, unknown>) => ({ raw, source: "/ws/pane-ade.json" });
  const sections: Record<string, ConfigSection> = {
    demo: { ...demoSection, parse: (raw) => raw ?? {} },
    hosts: { key: "hosts", parse: (raw) => raw ?? {}, globalOnly: true },
    ui: { key: "ui", parse: (raw) => raw ?? {}, globalOnly: ["themes"] },
  };

  test("layers merge over the global config in order", () => {
    write("pane-ade.json", { demo: { a: 1, b: 1 } });
    const config = load({
      sections,
      workspaceLayers: [layer({ demo: { b: 2, c: 2 } }), layer({ demo: { c: 3 } })],
    });
    expect(config.sections.demo).toEqual({ a: 1, b: 2, c: 3 });
  });

  test("a layer may set the keymap", () => {
    const config = load({
      workspaceLayers: [layer({ keymap: { bindings: { "ctrl+k": "x.y" } } })],
    });
    expect(config.keymap.bindings["ctrl+k"]).toEqual({ command: "x.y" });
  });

  test.each([
    [{ port: 1 }, /"port" is global/],
    [{ allowedOrigins: [] }, /"allowedOrigins" is global/],
    [{ hosts: {} }, /"hosts" is global/],
    [{ ui: { themes: [] } }, /"ui.themes" is global/],
  ])("refuses a global key: %j", (raw, message) => {
    expect(() => load({ sections, workspaceLayers: [layer(raw)] })).toThrow(message);
  });

  test("a global key's error names the workspace file", () => {
    expect(() => load({ sections, workspaceLayers: [layer({ port: 1 })] })).toThrow(
      /\/ws\/pane-ade\.json/,
    );
  });

  test("a section key not marked global may be set", () => {
    const config = load({ sections, workspaceLayers: [layer({ ui: { colorScheme: "dark" } })] });
    expect(config.sections.ui).toEqual({ colorScheme: "dark" });
  });
});

describe("pane sections", () => {
  test("uses the section default when the key is absent", () => {
    const config = load({ path: write("empty.json", {}), sections: { demo: demoSection } });
    expect(config.sections.demo).toEqual({ on: true });
  });

  test("validates and stores a present section", () => {
    const config = load({
      path: write("demo.json", { demo: { on: false } }),
      sections: { demo: demoSection },
    });
    expect(config.sections.demo).toEqual({ on: false });
  });

  test("rejects an invalid section value", () => {
    const path = write("bad-section.json", { demo: [] });
    expect(() => load({ path, sections: { demo: demoSection } })).toThrow(
      /config "demo" is invalid/,
    );
  });

  test("uses a section description when validation fails", () => {
    const path = write("described.json", { demo: true });
    const described: ConfigSection = {
      key: "demo",
      parse: () => null,
      describe: () => 'demo.on must be "yes" or "no"',
    };
    expect(() => load({ path, sections: { demo: described } })).toThrow(
      'demo.on must be "yes" or "no"',
    );
  });

  test("requires the registry key to match the section key", () => {
    expect(() => load({ sections: { wrong: demoSection } })).toThrow(/must match/);
  });
});

describe("keymap defaults", () => {
  test("composes defaults supplied by the command layer", () => {
    const defaults: Record<string, KeyBindingInput> = { "ctrl+k": "demo.cmd" };
    const config = load({ path: write("empty.json", {}), keymapDefaults: defaults });
    expect(config.keymap.bindings["ctrl+k"]).toEqual({ command: "demo.cmd" });
  });
});

describe("user commands", () => {
  const userCommandsSection: ConfigSection = {
    key: "userCommands",
    parse: (raw) => (raw === undefined ? [] : Array.isArray(raw) ? raw : null),
  };
  // NOTE: Only `pane.known` is registered, so a user command may target it and a keymap may name the user command.
  const known: CommandRegistry = {
    commands: [],
    isCommandId: (id) => id === "pane.known",
    validateArgs: () => {},
  };
  const entry = { title: "T", args: {}, keywords: [] };

  test("a keymap binding may name a user command, and one that cannot run is dropped", () => {
    const path = write("uc.json", {
      userCommands: [
        { ...entry, id: "user.ok", command: "pane.known" },
        { ...entry, id: "user.bad", command: "pane.missing" },
      ],
      keymap: { bindings: { "ctrl+k": "user.ok" } },
    });
    const config = load({ path, commands: known, sections: { userCommands: userCommandsSection } });
    expect(config.keymap.bindings["ctrl+k"]).toEqual({ command: "user.ok" });
    expect(config.sections.userCommands).toEqual([
      { ...entry, id: "user.ok", command: "pane.known" },
    ]);
  });
});
