import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConfigSchema } from "@pane-ade/sdk/server";
import { PANE_CONFIG_FILE, PANE_LOCAL_CONFIG_FILE, readPaneConfig } from "./pane-config.ts";

const schema: ConfigSchema = {
  safeParse(raw) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      typeof (raw as { name?: unknown }).name !== "string"
    ) {
      return { success: false };
    }
    const name = (raw as { name: string }).name;
    return { success: true, data: { name, shout: name.toUpperCase() } };
  },
};

describe("readPaneConfig", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pane-config-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("no file means no section", () => {
    expect(readPaneConfig(dir, schema)).toBeUndefined();
  });

  test("a file is parsed by the pane's schema, with its defaults", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), JSON.stringify({ name: "jira" }));
    expect(readPaneConfig(dir, schema)).toEqual({ name: "jira", shout: "JIRA" });
  });

  test("a file that is not JSON throws, naming the file", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), "{ nope");
    expect(() => readPaneConfig(dir, schema)).toThrow(`${PANE_CONFIG_FILE} is not valid JSON`);
  });

  test("a file the schema rejects throws", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), JSON.stringify({ name: 3 }));
    expect(() => readPaneConfig(dir, schema)).toThrow("does not match its config schema");
  });

  test("the local file merges over the shared one: objects key by key, arrays replace", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), JSON.stringify({ name: "jira", tags: ["a", "b"] }));
    writeFileSync(join(dir, PANE_LOCAL_CONFIG_FILE), JSON.stringify({ name: "mine" }));
    expect(readPaneConfig(dir, schema)).toEqual({ name: "mine", shout: "MINE" });
  });

  test("a local file alone is the whole section", () => {
    writeFileSync(join(dir, PANE_LOCAL_CONFIG_FILE), JSON.stringify({ name: "solo" }));
    expect(readPaneConfig(dir, schema)).toEqual({ name: "solo", shout: "SOLO" });
  });

  test("a local file that is not JSON throws, naming the file", () => {
    writeFileSync(join(dir, PANE_LOCAL_CONFIG_FILE), "{ nope");
    expect(() => readPaneConfig(dir, schema)).toThrow(
      `${PANE_LOCAL_CONFIG_FILE} is not valid JSON`,
    );
  });

  test("a file that is not a JSON object throws, naming the file", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), "[]");
    expect(() => readPaneConfig(dir, schema)).toThrow(
      `${PANE_CONFIG_FILE} must hold a JSON object`,
    );
  });

  test("a local file alone for a pane with no config schema names the local file", () => {
    writeFileSync(join(dir, PANE_LOCAL_CONFIG_FILE), "{}");
    expect(() => readPaneConfig(dir, undefined)).toThrow(
      `${PANE_LOCAL_CONFIG_FILE} is present, but the pane declares no`,
    );
  });

  test("a file for a pane with no config schema throws", () => {
    writeFileSync(join(dir, PANE_CONFIG_FILE), "{}");
    expect(() => readPaneConfig(dir, undefined)).toThrow("declares no `config` schema");
  });
});
