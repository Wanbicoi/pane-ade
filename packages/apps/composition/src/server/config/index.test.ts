import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  linksConfigSchema,
  PaneAdeError,
  readShowSingleTab,
  readStackHeaderDefault,
} from "@pane-ade/core";
import { createComposition } from "../composition.ts";
import { configSections, loadPaneAdeConfig } from "./index.ts";
import { layoutConfigSection } from "./layout.ts";

describe("configSections", () => {
  test("every section carries the schema it parses with", () => {
    const sections = Object.values(configSections(createComposition().server));
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) expect(section.schema).toBeDefined();
  });

  test("every section parses an absent value", () => {
    for (const section of Object.values(configSections(createComposition().server))) {
      expect(section.parse(undefined)).not.toBeNull();
    }
  });
});

const parseLayoutConfig = layoutConfigSection.parse;
const describeLayoutConfig = (raw: unknown) => layoutConfigSection.describe?.(raw);

describe("layout config section", () => {
  test("defaults to a dock with a bar on the top side", () => {
    const expected = { dock: [{ side: "top" as const, panes: [{ type: "bar" }] }] };
    expect(parseLayoutConfig(undefined)).toEqual(expected);
    expect(parseLayoutConfig(null)).toEqual(expected);
    expect(parseLayoutConfig({})).toEqual(expected);
  });

  test("an explicit empty dock stays empty", () => {
    expect(parseLayoutConfig({ dock: [] })).toEqual({ dock: [] });
  });

  test("parses the dock sides in their listed order", () => {
    expect(
      parseLayoutConfig({
        dock: [
          { side: "left", panes: ["ghost", { type: "terminal", config: { shell: "zsh" } }] },
          { side: "top", panes: [] },
        ],
      }),
    ).toEqual({
      dock: [
        {
          side: "left",
          panes: [{ type: "ghost" }, { type: "terminal", config: { shell: "zsh" } }],
        },
        { side: "top", panes: [] },
      ],
    });
  });

  test("rejects malformed sections with a described path", () => {
    const cases: [unknown, RegExp][] = [
      ["no", /layout must be an object/],
      [{ dock: "x" }, /layout.dock must be a list of sides/],
      [{ dock: [{ side: "middle" }] }, /layout.dock\[0\].side must be one of/],
      [{ other: 1 }, /layout has unknown key "other"/],
      [{ dock: null }, /layout.dock must be a list of sides/],
      [{ stack: null }, /layout.stack must be an object/],
      [
        { dock: [{ side: "left", panes: [{ type: "pane", extra: 1 }] }] },
        /layout.dock\[0\].panes\[0\] has unknown key "extra"/,
      ],
      [
        {
          dock: [
            { side: "left", panes: [] },
            { side: "left", panes: [] },
          ],
        },
        /layout.dock\[1\] side "left" is listed twice/,
      ],
    ];
    for (const [raw, message] of cases) {
      expect(parseLayoutConfig(raw)).toBeNull();
      expect(describeLayoutConfig(raw)).toMatch(message);
    }
  });

  test("names layout.dock when the old layout.edgy key is used", () => {
    expect(parseLayoutConfig({ edgy: { left: ["terminal"] } })).toBeNull();
    expect(describeLayoutConfig({ edgy: { left: ["terminal"] } })).toBe(
      'config "layout.edgy" was replaced by "layout.dock"',
    );
  });
});

function load<T>(body: unknown, then: (config: ReturnType<typeof loadPaneAdeConfig>) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-bar-"));
  const path = join(dir, "pane-ade.json");
  writeFileSync(path, JSON.stringify(body));
  try {
    return then(loadPaneAdeConfig({ path, cwd: dir, env: {} }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Seeds = { dock: { panes: { type: string; config?: unknown }[] }[] };

describe("loadPaneAdeConfig", () => {
  test("composes pane sections, defaults, and the shipped keymap", () => {
    load({ search: { openPlacement: "tab" }, terminal: { shell: "/bin/sh" } }, (config) => {
      expect(config.sections.search).toMatchObject({ openPlacement: "tab" });
      expect(config.sections.terminal).toEqual({ shell: "/bin/sh", gpuAcceleration: true });
      expect(config.keymap.bindings["ctrl+b f w"]).toEqual({ command: "search.workspaces" });
      expect(config.sections.ui).toMatchObject({ themes: [], colorScheme: "system" });
    });
  });

  test("seeds a bar on the top side by default", () => {
    load({}, (config) => {
      const dock = (config.sections.layout as Seeds).dock;
      expect(dock).toHaveLength(1);
      expect(dock[0]).toMatchObject({ side: "top", panes: [{ type: "bar" }] });
    });
  });

  test("an explicit empty dock stays empty, so there is no bar to seed", () => {
    load({ layout: { dock: [] } }, (config) => {
      expect((config.sections.layout as Seeds).dock).toEqual([]);
    });
  });

  test("a dock without a bar keeps exactly what was configured", () => {
    load({ layout: { dock: [{ side: "left", panes: ["terminal"] }] } }, (config) => {
      expect((config.sections.layout as Seeds).dock).toMatchObject([
        { side: "left", panes: [{ type: "terminal" }] },
      ]);
    });
  });

  test("parses the layout.dock section through loadPaneAdeConfig", () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-dock-"));
    const path = join(dir, "pane-ade.json");
    writeFileSync(
      path,
      JSON.stringify({ layout: { dock: [{ side: "bottom", panes: ["terminal"] }] } }),
    );
    try {
      const config = loadPaneAdeConfig({ path, cwd: dir, env: {} });
      expect(config.sections.layout).toEqual({
        dock: [{ side: "bottom", panes: [{ type: "terminal" }] }],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("uses section defaults when pane-ade.json is empty", () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-compose-"));
    const path = join(dir, "pane-ade.json");
    writeFileSync(path, "{}");
    try {
      const config = loadPaneAdeConfig({ path, cwd: dir, env: {} });
      expect(config.sections.search).toMatchObject({
        openPlacement: "tab",
        hidden: [],
      });
      expect(config.sections.terminal).toEqual({ shell: null, gpuAcceleration: true });
      expect(config.sections.ui).toMatchObject({ themes: [], colorScheme: "system" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("resolves each theme css against the config directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-compose-"));
    const path = join(dir, "pane-ade.json");
    writeFileSync(
      path,
      JSON.stringify({
        ui: {
          themes: [
            { name: "day", css: "./day.css", scheme: "light" },
            { name: "night", css: "/abs/night.css", scheme: "dark" },
          ],
          colorScheme: "dark",
          defaultDark: "night",
        },
      }),
    );
    try {
      const config = loadPaneAdeConfig({ path, cwd: dir, env: {} });
      expect(config.sections.ui).toMatchObject({
        themes: [
          { name: "day", css: join(dir, "day.css"), scheme: "light" },
          { name: "night", css: "/abs/night.css", scheme: "dark" },
        ],
        colorScheme: "dark",
        defaultDark: "night",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("adds a pane's own stylesheet to every theme, before css meant for one theme", () => {
    const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-compose-"));
    const path = join(dir, "pane-ade.json");
    writeFileSync(
      path,
      JSON.stringify({
        ui: {
          themes: [
            { name: "day", css: "/t/day.css", scheme: "light" },
            { name: "night", css: "/t/night.css", scheme: "dark" },
          ],
        },
      }),
    );
    const composition = createComposition({
      themes: [{ name: "night", css: "/p/night-extra.css", scheme: "dark" }],
      stylesheets: ["/p/pane.css"],
    });
    try {
      const config = loadPaneAdeConfig({ path, cwd: dir, env: {} }, composition);

      expect(config.sections.ui).toMatchObject({
        themes: [
          { name: "day", addons: ["/p/pane.css"] },
          { name: "night", addons: ["/p/pane.css", "/p/night-extra.css"] },
        ],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rejects a ui section with a duplicate name, a bad default or the old customCss", () => {
    const bad: unknown[] = [
      {
        themes: [
          { name: "a", css: "a.css", scheme: "light" },
          { name: "a", css: "b.css", scheme: "dark" },
        ],
      },
      { themes: [{ name: "a", css: "a.css", scheme: "light" }], defaultDark: "a" },
      { themes: [], defaultLight: "missing" },
      { colorScheme: "auto" },
      { customCss: "./theme.css" },
    ];
    for (const ui of bad) {
      const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-compose-"));
      const path = join(dir, "pane-ade.json");
      writeFileSync(path, JSON.stringify({ ui }));
      try {
        expect(() => loadPaneAdeConfig({ path, cwd: dir, env: {} })).toThrow(PaneAdeError);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test("rejects unknown keys in pane sections with one error shape", () => {
    const cases: [string, unknown][] = [
      ["terminal", { shell: "/bin/sh", extra: true }],
      ["terminal", { shell: 5 }],
      ["search", { openFiles: "new" }],
      ["search", { openPlacement: "reuse" }],
      ["explorer", { ignore: [], extra: true }],
      ["explorer", { ignore: "dist/" }],
    ];
    for (const [section, body] of cases) {
      const dir = mkdtempSync(join(tmpdir(), "pane-ade-config-reject-"));
      const path = join(dir, "pane-ade.json");
      writeFileSync(path, JSON.stringify({ [section]: body }));
      try {
        expect(() => loadPaneAdeConfig({ path, cwd: dir, env: {} })).toThrow(PaneAdeError);
        expect(() => loadPaneAdeConfig({ path, cwd: dir, env: {} })).toThrow(
          `config "${section}" is invalid`,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe("links config", () => {
  function matches(config: ReturnType<typeof loadPaneAdeConfig>, text: string): string[] {
    const links = linksConfigSchema.parse(config.sections.links);
    const found: string[] = [];
    for (const link of links.patterns) {
      for (const match of text.matchAll(new RegExp(link.pattern, "g"))) {
        found.push(`${link.command}:${match[1] ?? match[0]}`);
      }
    }
    return found;
  }

  test("the default patterns open in a tab", () => {
    load({}, (config) => {
      const links = linksConfigSchema.parse(config.sections.links);
      expect(links.patterns.map((link) => [link.command, link.placement])).toEqual([
        ["web.openExternal", "tab"],
        ["web.openExternal", "tab"],
        ["editor.openLink", "tab"],
      ]);
    });
  });

  test("a pattern's placement must be tab or split", () => {
    expect(
      linksConfigSchema.safeParse({
        patterns: [{ pattern: "x", panes: ["terminal"], command: "c", placement: "float" }],
      }).success,
    ).toBe(false);
  });

  test("a config without links gets default url and file patterns for terminal and editor", () => {
    load({}, (config) => {
      const links = linksConfigSchema.parse(config.sections.links);
      expect(links.patterns.map((link) => link.command)).toEqual([
        "web.openExternal",
        "web.openExternal",
        "editor.openLink",
      ]);
      expect(links.patterns.every((link) => link.panes.join() === "terminal,editor")).toBe(true);
      expect(
        matches(
          config,
          "see https://a.dev/x. and [d](https://b.dev/y) at src/app.ts:4:2, ./r.ts ../u.ts /abs/f.ts and plain.ts:9",
        ),
        // NOTE: The bare-url pattern also matches inside the markdown link; the link
        // model keeps the first pattern's span.
      ).toEqual([
        "web.openExternal:https://b.dev/y",
        "web.openExternal:https://a.dev/x",
        "web.openExternal:https://b.dev/y",
        "editor.openLink:src/app.ts:4:2",
        "editor.openLink:./r.ts",
        "editor.openLink:../u.ts",
        "editor.openLink:/abs/f.ts",
        "editor.openLink:plain.ts:9",
      ]);
    });
  });

  test("a Windows drive path links whole, with its line, and is not cut to its file name", () => {
    load({}, (config) => {
      expect(
        matches(
          config,
          "at C:\\repo\\src\\a.ts:12, C:/repo/b.ts:3:4 and C:\\x\\README.md, not src\\c.ts:5",
        ).filter((m) => m.startsWith("editor.openLink:")),
      ).toEqual([
        "editor.openLink:C:\\repo\\src\\a.ts:12",
        "editor.openLink:C:/repo/b.ts:3:4",
        "editor.openLink:C:\\x\\README.md",
      ]);
    });
  });

  test("bare words and urls are not file links", () => {
    load({}, (config) => {
      expect(
        matches(config, "hello world https://a.dev/p/q").filter((m) =>
          m.startsWith("editor.openLink:"),
        ),
      ).toEqual([]);
    });
  });

  test("times, ratios and word/word prose are not file links", () => {
    load({}, (config) => {
      expect(
        matches(config, "at 9:59 use back/forth and/or 1/2 or 3:1 on v1.2:3 /help e.g.").filter(
          (m) => m.startsWith("editor.openLink:"),
        ),
      ).toEqual([]);
    });
  });

  test("a path still links with an extension or a ./ ../ ~/ / prefix", () => {
    load({}, (config) => {
      expect(
        matches(config, "src/a.ts a/b.test.ts:3 ./run ~/x/y /etc/hosts").filter((m) =>
          m.startsWith("editor.openLink:"),
        ),
      ).toEqual([
        "editor.openLink:src/a.ts",
        "editor.openLink:a/b.test.ts:3",
        "editor.openLink:./run",
        "editor.openLink:~/x/y",
        "editor.openLink:/etc/hosts",
      ]);
    });
  });

  test("your own patterns replace the defaults, and args default to none", () => {
    load(
      {
        links: {
          patterns: [{ pattern: "[A-Z]+-\\d+", panes: ["terminal"], command: "search.open" }],
        },
      },
      (config) => {
        expect(config.sections.links).toEqual({
          activation: "click",
          patterns: [
            {
              pattern: "[A-Z]+-\\d+",
              panes: ["terminal"],
              command: "search.open",
              args: {},
              placement: "tab",
            },
          ],
        });
      },
    );
  });
});

describe("links config rejection", () => {
  test("names the pattern that is not a regular expression", () => {
    const dir = mkdtempSync(join(tmpdir(), "ade-config-links-"));
    const path = join(dir, "ade.json");
    writeFileSync(
      path,
      JSON.stringify({
        links: { patterns: [{ pattern: "(", panes: ["terminal"], command: "search.open" }] },
      }),
    );
    try {
      expect(() => loadPaneAdeConfig({ path, cwd: dir, env: {} })).toThrow(
        "links.patterns[0].pattern must be a valid regular expression",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("layout.stack config", () => {
  test("is absent unless configured, and the default header is the top", () => {
    expect(parseLayoutConfig({ dock: [] })).not.toHaveProperty("stack");
    expect(readStackHeaderDefault(undefined)).toBe("top");
    expect(readStackHeaderDefault({ layout: { dock: [] } })).toBe("top");
  });

  test("accepts each header position and exposes it as the default", () => {
    for (const header of ["top", "bottom", "left", "right"] as const) {
      const parsed = parseLayoutConfig({ stack: { header } });
      expect(parsed).toMatchObject({ stack: { header } });
      expect(readStackHeaderDefault({ layout: parsed })).toBe(header);
    }
  });

  test("rejects an unknown position, an unknown key and a non-object", () => {
    for (const [raw, message] of [
      [{ stack: { header: "middle" } }, /layout.stack.header must be one of/],
      [{ stack: { tabs: 1 } }, /layout.stack has unknown key "tabs"/],
      [{ stack: "left" }, /layout.stack must be an object/],
    ] as const) {
      expect(parseLayoutConfig(raw)).toBeNull();
      expect(describeLayoutConfig(raw)).toMatch(message);
    }
  });
});

describe("layout.stack.showSingleTab config", () => {
  test("is off unless configured, whatever else layout.stack says", () => {
    expect(readShowSingleTab(undefined)).toBe(false);
    expect(readShowSingleTab({ layout: { dock: [] } })).toBe(false);
    expect(readShowSingleTab({ layout: parseLayoutConfig({ stack: { header: "left" } }) })).toBe(
      false,
    );
  });

  test("accepts true and false and exposes the value", () => {
    for (const showSingleTab of [true, false]) {
      const parsed = parseLayoutConfig({ stack: { showSingleTab } });
      expect(parsed).toMatchObject({ stack: { showSingleTab } });
      expect(readShowSingleTab({ layout: parsed })).toBe(showSingleTab);
    }
  });

  test("can be set together with the header position", () => {
    const parsed = parseLayoutConfig({ stack: { header: "bottom", showSingleTab: true } });
    expect(parsed).toMatchObject({ stack: { header: "bottom", showSingleTab: true } });
    expect(readStackHeaderDefault({ layout: parsed })).toBe("bottom");
  });

  test("rejects a value that is not a boolean", () => {
    const raw = { stack: { showSingleTab: "yes" } };
    expect(parseLayoutConfig(raw)).toBeNull();
    expect(describeLayoutConfig(raw)).toMatch(/layout.stack.showSingleTab must be true or false/);
  });
});
