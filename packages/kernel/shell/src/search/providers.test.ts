/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import type { CommandMeta, Pane } from "@pane-ade/core";
import type { SearchContext, SearchProvider } from "@pane-ade/sdk/client";

const contributed: SearchProvider[] = [];
let recent: string[] = [];
const previewed: string[] = [];
const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  getRecentCommands: () => recent,
  paneTitle: () => "",
  themeChoices: () => [
    { name: "catppuccin-mocha", previewed: true },
    { name: "rose-pine", previewed: false },
  ],
  previewTheme: (name: string) => previewed.push(name),
  trpcSend: () => {},
  workbench: {
    runCommand: () => {},
    focusPane: () => {},
  },
}));

const { buildResults, SEARCH_PROVIDERS } = await import("./providers.ts");

function plan(providers: readonly SearchProvider[], kind?: string) {
  return kind === undefined
    ? { providers, mixed: true }
    : { providers: providers.filter((provider) => provider.kind === kind), mixed: false };
}

const context: SearchContext = {
  query: "needle",
  workspaces: [],
  panes: [],
  surfaces: {},
  commands: [],
  keymap: null,
};

describe("buildResults", () => {
  test("includes providers contributed by other panes, not only this pane's own", () => {
    contributed.length = 0;
    contributed.push({
      kind: "entry",
      search: () => [{ key: "entry:1", title: "A needle entry", score: 500, run: () => {} }],
    });
    const results = buildResults(context, 10, plan(contributed), []);
    expect(results.map((result) => result.key)).toEqual(["entry:1"]);
    expect(results[0]?.kind).toBe("entry");
  });

  test("a filter keeps only that kind", () => {
    contributed.length = 0;
    contributed.push(
      { kind: "entry", search: () => [{ key: "w", title: "w", score: 1, run: () => {} }] },
      { kind: "gadget", search: () => [{ key: "g", title: "g", score: 2, run: () => {} }] },
    );
    expect(
      buildResults(context, 10, plan(contributed, "gadget"), []).map((result) => result.key),
    ).toEqual(["g"]);
  });

  test("results are ranked by score across providers", () => {
    contributed.length = 0;
    contributed.push(
      { kind: "a", search: () => [{ key: "low", title: "low", score: 1, run: () => {} }] },
      { kind: "b", search: () => [{ key: "high", title: "high", score: 9, run: () => {} }] },
    );
    expect(buildResults(context, 10, plan(contributed), []).map((result) => result.key)).toEqual([
      "high",
      "low",
    ]);
  });
});

describe("shell providers", () => {
  // NOTE: `workbench.pick` finds a provider by kind, so two providers of one kind would
  // answer each other's picks (a name prompt once landed on the `#` text search).
  test("each kind is served by exactly one provider", () => {
    const kinds = SEARCH_PROVIDERS.map((provider) => provider.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});

describe("command shortcuts", () => {
  const command = (id: string): CommandMeta => ({ id, title: `Do ${id}`, group: "test" });
  const keymap = {
    leader: "ctrl+b",
    timeoutMs: 1000,
    bindings: {
      "ctrl+b x": { command: "a" },
      "ctrl+shift+b": { command: "b", args: { index: 1 } },
      "alt+g": { command: "c", scope: "search" },
    },
  };

  test("a command row shows the key that runs it, in keymap-help form", () => {
    const rows = buildResults(
      { ...context, query: "", commands: [command("a"), command("b"), command("c")], keymap },
      10,
      plan([...SEARCH_PROVIDERS]),
      [],
    );
    const byKey = new Map(rows.map((row) => [row.key, row.shortcut]));
    expect(byKey.get("command:a")).toBe("<leader> x");
    expect(byKey.get("command:b")).toBeUndefined();
    expect(byKey.get("command:c")).toBeUndefined();
  });
});

describe("recent commands", () => {
  const command = (id: string): CommandMeta => ({ id, title: `Do ${id}`, group: "test" });
  const commands = ["a", "b", "c"].map(command);

  function run(query: string): { key: string; badge?: string }[] {
    return buildResults({ ...context, query, commands }, 10, plan([...SEARCH_PROVIDERS]), []);
  }

  test("lead an empty query, newest first, tagged recent", () => {
    recent = ["c", "a"];
    const results = run("");
    expect(results.map((result) => result.key)).toEqual(["command:c", "command:a", "command:b"]);
    expect(results.map((result) => result.badge)).toEqual(["recent", "recent", "cmd"]);
  });

  test("keep the registry order when nothing ran", () => {
    recent = [];
    expect(run("").map((result) => result.key)).toEqual(["command:a", "command:b", "command:c"]);
  });

  test("outrank an equal match for a typed query", () => {
    recent = ["c"];
    expect(run("Do")[0]?.key).toBe("command:c");
  });

  test("ignore an id no command has", () => {
    recent = ["gone"];
    expect(run("").map((result) => result.key)).toEqual(["command:a", "command:b", "command:c"]);
  });
});

describe("command ids", () => {
  const commands: CommandMeta[] = [
    { id: "theme.try", title: "Try next theme", group: "test" },
    { id: "workspace.next", title: "Next workspace", group: "test" },
    { id: "pane.close", title: "Close the pane", group: "test" },
  ];

  function run(query: string): string[] {
    recent = [];
    return buildResults({ ...context, query, commands }, 10, plan([...SEARCH_PROVIDERS]), []).map(
      (result) => result.key,
    );
  }

  test("a typed id finds its command in the normal search", () => {
    expect(run("theme.try")).toContain("command:theme.try");
    expect(run("workspace.next")).toContain("command:workspace.next");
  });

  test("a title still finds its command", () => {
    expect(run("Close the pane")).toContain("command:pane.close");
  });

  test("a title match ranks above an id-only match", () => {
    recent = [];
    const ranked = buildResults(
      {
        ...context,
        query: "alpha",
        commands: [
          { id: "alpha.tool", title: "Unrelated thing", group: "test" },
          { id: "run.it", title: "Run alpha", group: "test" },
        ],
      },
      10,
      plan([...SEARCH_PROVIDERS]),
      [],
    ).map((result) => result.key);
    expect(ranked[0]).toBe("command:run.it");
    expect(ranked).toContain("command:alpha.tool");
  });
});

describe("workspace results", () => {
  const ws = (id: string) => ({
    id,
    name: id,
    host: "local",
    icon: "folder-open",
    path: `/${id}`,
    createdAt: 0,
    updatedAt: 0,
  });
  const workspaces = [ws("a"), ws("b"), ws("c")];

  test("keep the workspace order when there is no query", () => {
    contributed.length = 0;
    contributed.push(...SEARCH_PROVIDERS);
    const keys = buildResults(
      { ...context, query: "", workspaces },
      10,
      plan(contributed, "workspace"),
      [],
    ).map((result) => result.key);
    expect(keys).toEqual(["workspace:a", "workspace:b", "workspace:c"]);
  });

  test("a query finds a workspace by name", () => {
    contributed.length = 0;
    contributed.push(...SEARCH_PROVIDERS);
    const results = buildResults(
      { ...context, query: "c", workspaces },
      10,
      plan(contributed, "workspace"),
      [],
    );
    expect(results[0]?.key).toBe("workspace:c");
  });
});

describe("pane results", () => {
  const paneOn = (id: string, surfaceId: string): Pane => ({
    id,
    surfaceId,
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  });
  const surfaces: SearchContext["surfaces"] = {
    w_1: { id: "w_1", kind: "workspace", root: null },
    "dock:left": { id: "dock:left", kind: "dock", root: null, side: "left", order: 0 },
    f_1: { id: "f_1", kind: "float", root: null, dx: 0, dy: 0, width: 400, height: 300, z: 1 },
  };

  test("only a pane on a float surface is badged as floating", () => {
    contributed.length = 0;
    contributed.push(...SEARCH_PROVIDERS);
    const results = buildResults(
      {
        ...context,
        query: "",
        surfaces,
        panes: [paneOn("p1", "w_1"), paneOn("p2", "dock:left"), paneOn("p3", "f_1")],
      },
      10,
      plan(contributed, "pane"),
      [],
    );
    expect(Object.fromEntries(results.map((result) => [result.key, result.badge]))).toEqual({
      "pane:p1": undefined,
      "pane:p2": undefined,
      "pane:p3": "float",
    });
  });
});

describe("theme search", () => {
  const themes = SEARCH_PROVIDERS.filter((provider) => provider.kind === "theme");

  test("the % scope lists the configured themes and previews the chosen one", () => {
    expect(themes[0]?.prefix).toBe("%");
    const results = buildResults({ ...context, query: "" }, 10, plan(themes, "theme"), []);
    expect(results.map((result) => result.title)).toEqual(["catppuccin-mocha", "rose-pine"]);
    expect(results[0]?.badge).toBe("previewing");
    results[1]?.run();
    expect(previewed).toEqual(["rose-pine"]);
  });

  test("a query narrows the themes and the unprefixed search leaves them out", () => {
    const narrowed = buildResults({ ...context, query: "mocha" }, 10, plan(themes, "theme"), []);
    expect(narrowed.map((result) => result.title)).toEqual(["catppuccin-mocha"]);
    expect(buildResults(context, 10, plan(SEARCH_PROVIDERS), []).map((r) => r.kind)).not.toContain(
      "theme",
    );
  });
});
