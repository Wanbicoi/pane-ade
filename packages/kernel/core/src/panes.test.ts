import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { PaneAdeError } from "./errors.ts";
import {
  emptyPaneDefinition,
  type PaneRegistry,
  parsePaneConfig,
  parsePaneConfigWith,
  parseWithSchema,
  readPaneConfigWith,
} from "./panes.ts";
import type { PaneDefinition } from "./types.ts";

const notePane: PaneDefinition<"note", { text: string }> = {
  type: "note",
  defaultConfig: { text: "" },
  configSchema: z.object({ text: z.string() }),
};

const registry: PaneRegistry = {
  empty: emptyPaneDefinition("empty"),
  note: notePane,
};

describe("emptyPaneDefinition", () => {
  test("accepts an empty object", () => {
    const definition = emptyPaneDefinition("empty");
    expect(parseWithSchema(definition.configSchema, {})).toEqual({});
  });

  test("rejects non-empty configs", () => {
    expect(parseWithSchema(emptyPaneDefinition("empty").configSchema, { nested: true })).toBeNull();
  });

  test("rejects missing, null, array, and scalar configs", () => {
    for (const raw of [undefined, null, [], "text", 42]) {
      expect(parseWithSchema(emptyPaneDefinition("empty").configSchema, raw)).toBeNull();
    }
  });
});

describe("parsePaneConfig", () => {
  test("parses a config and falls back to the definition default", () => {
    expect(parsePaneConfig(notePane, { text: "hi" })).toEqual({ text: "hi" });
    expect(parsePaneConfig(notePane, { text: 1 })).toEqual({ text: "" });
    expect(parsePaneConfig(notePane, undefined)).toEqual({ text: "" });
  });
});

describe("parsePaneConfigWith", () => {
  test("validates a known kind", () => {
    expect(parsePaneConfigWith(registry, "note", { text: "hi" })).toEqual({ text: "hi" });
  });

  test("decodes a persisted JSON string", () => {
    expect(parsePaneConfigWith(registry, "note", '{"text":"stored"}')).toEqual({ text: "stored" });
  });

  test("defaults a missing config", () => {
    for (const raw of [undefined, null, "", "   "]) {
      expect(parsePaneConfigWith(registry, "note", raw)).toEqual({ text: "" });
    }
  });

  test("rejects an invalid config instead of falling back", () => {
    expect(() => parsePaneConfigWith(registry, "note", { text: 1 })).toThrow(PaneAdeError);
    expect(() => parsePaneConfigWith(registry, "note", { text: 1 })).toThrow(
      /invalid config for pane type "note": text /,
    );
  });

  test("rejects a malformed JSON string", () => {
    expect(() => parsePaneConfigWith(registry, "note", "not json")).toThrow(PaneAdeError);
    expect(() => parsePaneConfigWith(registry, "note", "not json")).toThrow(/not valid JSON/);
  });

  test("throws PaneAdeError for an unknown kind on write", () => {
    expect(() => parsePaneConfigWith(registry, "removed", {})).toThrow(PaneAdeError);
    expect(() => parsePaneConfigWith(registry, "removed", {})).toThrow(/unknown pane type/);
  });
});

describe("readPaneConfigWith", () => {
  test("keeps the raw config for an unknown kind", () => {
    expect(readPaneConfigWith(registry, "removed", { anything: true })).toEqual({
      anything: true,
    });
    expect(readPaneConfigWith(registry, "removed", '{"anything":true}')).toEqual({
      anything: true,
    });
  });

  test("defaults to an empty object when the persisted config is missing", () => {
    expect(readPaneConfigWith(registry, "removed", "")).toEqual({});
    expect(readPaneConfigWith(registry, "removed", "not json")).toEqual({});
  });

  test("validates a known kind", () => {
    expect(readPaneConfigWith(registry, "note", { text: "hi" })).toEqual({ text: "hi" });
    expect(readPaneConfigWith(registry, "note", { text: 1 })).toEqual({ text: "" });
    expect(readPaneConfigWith(registry, "note", "not json")).toEqual({ text: "" });
  });
});

describe("pane traits", () => {
  test("a definition carries the traits it declares", () => {
    const definition = emptyPaneDefinition("ruler", {
      traits: { headerless: true, fixedSize: "fit", closable: false, narrow: true },
    });
    expect(definition.traits).toEqual({
      headerless: true,
      fixedSize: "fit",
      closable: false,
      narrow: true,
    });
  });

  test("a definition without traits has none", () => {
    expect(emptyPaneDefinition("plain").traits).toBeUndefined();
  });
});
