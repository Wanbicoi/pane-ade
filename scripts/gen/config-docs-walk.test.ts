import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { renderConfigDocs, walkConfig } from "./config-docs-walk.ts";

const OPTIONS = { io: "input", unrepresentable: "any", cycles: "ref", reused: "inline" } as const;

const sectionSchema = z
  .strictObject({
    mode: z.enum(["a", "b"]).default("a").meta({ description: "Which mode." }),
    items: z
      .array(
        z.strictObject({
          name: z.string().meta({ description: "Item name." }),
          note: z.string().optional().meta({ description: "Item note." }),
        }),
      )
      .default([])
      .meta({ description: "The items." }),
    free: z.record(z.string(), z.unknown()).default({}).meta({ description: "Anything." }),
  })
  .meta({ description: "A section." });

const sections = { demo: z.toJSONSchema(sectionSchema, OPTIONS) };
const noPane = () => undefined;

describe("walkConfig", () => {
  const used = {
    demo: { mode: "b", items: [{ name: "x" }, { name: "y", note: "n" }] },
  };
  const walkUsed = () => walkConfig({ config: used, sections, paneConfig: noPane });

  test("a valid config has no problems and carries the section description", () => {
    const docs = walkUsed();
    expect(docs.problems).toEqual([]);
    expect(docs.sections[0]?.description).toBe("A section.");
  });

  test("list items share one row per key, in first-seen order", () => {
    expect(walkUsed().sections[0]?.rows.map((row) => row.path)).toEqual([
      "demo.mode",
      "demo.items",
      "demo.items[].name",
      "demo.items[].note",
    ]);
  });

  test("a row carries the type, default, example and description of its schema", () => {
    expect(walkUsed().sections[0]?.rows[0]).toMatchObject({
      type: '"a" | "b"',
      defaultText: '"a"',
      exampleText: '"b"',
      description: "Which mode.",
    });
  });

  test("a row is required unless its schema key is optional, and shows the first value", () => {
    const rows = walkUsed().sections[0]?.rows;
    expect(rows?.[2]).toMatchObject({ required: true, exampleText: '"x"' });
    expect(rows?.[3]).toMatchObject({ required: false, exampleText: '"n"' });
  });

  test("does not look inside a free-form value", () => {
    const docs = walkConfig({
      config: { demo: { free: { anything: { goes: 1 } } } },
      sections,
      paneConfig: noPane,
    });
    expect(docs.problems).toEqual([]);
    expect(docs.sections[0]?.rows.map((row) => row.path)).toEqual(["demo.free"]);
  });

  test("reports a key no schema knows, in a section and in a list item", () => {
    const docs = walkConfig({
      config: { demo: { nope: 1, items: [{ name: "x", extra: true }] } },
      sections,
      paneConfig: noPane,
    });
    expect(docs.problems).toEqual([
      "demo.nope: no schema knows this key",
      "demo.items[].extra: no schema knows this key",
    ]);
  });

  test("reports a section nobody registered", () => {
    const docs = walkConfig({ config: { ghost: {} }, sections, paneConfig: noPane });
    expect(docs.problems).toEqual(["ghost: no config section has this key"]);
  });

  test("reports a key and a section whose schema has no description", () => {
    const bare = z.strictObject({ plain: z.string() });
    const docs = walkConfig({
      config: { bare: { plain: "x" } },
      sections: { bare: z.toJSONSchema(bare, OPTIONS) },
      paneConfig: noPane,
    });
    expect(docs.problems).toEqual([
      "bare: the section's schema has no description; add .meta({ description })",
      "bare.plain: its schema has no description; add .meta({ description })",
    ]);
  });

  test("a config beside a pane type is described by that pane type's schema", () => {
    const dock = z
      .strictObject({
        panes: z
          .array(
            z.strictObject({
              type: z.string().meta({ description: "Pane type." }),
              config: z.unknown().optional().meta({ description: "Pane config." }),
            }),
          )
          .meta({ description: "Panes." }),
      })
      .meta({ description: "Dock." });
    const pane = z.strictObject({ shell: z.string().meta({ description: "The shell." }) });
    const docs = walkConfig({
      config: { dock: { panes: [{ type: "terminal", config: { shell: "zsh" } }, "ghost"] } },
      sections: { dock: z.toJSONSchema(dock, OPTIONS) },
      paneConfig: (type) => (type === "terminal" ? z.toJSONSchema(pane, OPTIONS) : undefined),
    });
    expect(docs.problems).toEqual([]);
    expect(docs.sections[0]?.rows.map((row) => row.path)).toEqual([
      "dock.panes",
      "dock.panes[].type",
      "dock.panes[].config",
      "dock.panes[].config.shell",
    ]);
  });
});

describe("renderConfigDocs", () => {
  test("renders one table per section and escapes table pipes", () => {
    const docs = walkConfig({
      config: { demo: { mode: "a" } },
      sections,
      paneConfig: noPane,
    });
    const text = renderConfigDocs(docs, "x.json");
    expect(text).toContain("## `demo`");
    expect(text).toContain("A section.");
    expect(text).toContain('| `demo.mode` | "a" \\| "b" | `"a"` | `"a"` | Which mode. |');
  });
});
