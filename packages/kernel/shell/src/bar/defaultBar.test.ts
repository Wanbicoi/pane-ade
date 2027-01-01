import { describe, expect, test } from "bun:test";
import type { CommandMeta } from "@pane-ade/sdk";
import { composeDefaultBar, composeMobileBar } from "./defaultBar.ts";

const command = (id: string, bar: CommandMeta["bar"], title = id): CommandMeta => ({
  id,
  title,
  group: "test",
  bar,
});

const search: CommandMeta[] = [
  command("search.open", { side: "right", order: 0, icon: "search" }, "Open search"),
  command(
    "search.workspaces",
    { side: "left", order: 0, label: "workspaces", icon: "folder-tree" },
    "Go to workspace",
  ),
];

const panes: CommandMeta[] = [
  command(
    "pane.newTerminal",
    { side: "right", menu: "new-pane", order: 10, label: "terminal", icon: "monitor" },
    "New terminal pane",
  ),
  command(
    "pane.newAgents",
    {
      side: "right",
      menu: "new-pane",
      order: 11,
      label: "agents",
      icon: "users",
      separatorBefore: true,
    },
    "New agents pane",
  ),
  command(
    "pane.newEditor",
    { side: "right", menu: "new-pane", order: 9, label: "editor", icon: "file-code" },
    "New editor pane",
  ),
];

const kernel: CommandMeta[] = [
  command("dock.toggleCollapse", { side: "right", order: 100, icon: "panel-left-close" }),
];

describe("composeDefaultBar", () => {
  test("fills every region from the commands that publish a placement", () => {
    const bar = composeDefaultBar({}, [...search, ...panes, ...kernel]);

    expect(bar.left).toEqual([
      { command: "search.workspaces", label: "workspaces", icon: "folder-tree" },
    ]);
    expect(bar.center).toEqual([]);
    expect(bar.right).toEqual([
      { command: "search.open", label: undefined, icon: "search" },
      {
        menu: [
          {
            command: "pane.newEditor",
            label: "editor",
            icon: "file-code",
            separatorBefore: false,
          },
          {
            command: "pane.newTerminal",
            label: "terminal",
            icon: "monitor",
            separatorBefore: false,
          },
          {
            command: "pane.newAgents",
            label: "agents",
            icon: "users",
            separatorBefore: true,
          },
        ],
        label: undefined,
        icon: "plus",
      },
      { command: "dock.toggleCollapse", label: undefined, icon: "panel-left-close" },
    ]);
  });

  test("resolves only registered commands, so a removed pane removes its entry", () => {
    const without = composeDefaultBar({}, [...search, ...kernel]);

    expect(without.right.map((entry) => ("command" in entry ? entry.command : "menu"))).toEqual([
      "search.open",
      "dock.toggleCollapse",
    ]);
  });

  test("drops a bar menu nobody contributes to", () => {
    const bar = composeDefaultBar({}, [...search, ...kernel]);

    expect(bar.right.some((entry) => "menu" in entry)).toBe(false);
  });

  test("a region the config gives replaces its default entries", () => {
    const bar = composeDefaultBar({ left: [{ command: "custom.left" }], center: [] }, [
      ...search,
      ...panes,
      ...kernel,
    ]);

    expect(bar.left).toEqual([{ command: "custom.left" }]);
    expect(bar.center).toEqual([]);
    expect(bar.right.some((entry) => "menu" in entry)).toBe(true);
  });

  test("places a contributed widget on its side, sorted with the buttons", () => {
    const bar = composeDefaultBar({}, search, {
      "notes.clock": { side: "left", order: 5 },
      "notes.first": { side: "left", order: -1 },
    });

    expect(bar.left).toEqual([
      { widget: "notes.first" },
      { command: "search.workspaces", label: "workspaces", icon: "folder-tree" },
      { widget: "notes.clock" },
    ]);
  });

  test("a region the config gives leaves the widgets out", () => {
    const bar = composeDefaultBar({ center: [] }, [], { "notes.clock": { side: "center" } });

    expect(bar.center).toEqual([]);
  });

  test("a command that lists two placements shows in both bars, each in its own region", () => {
    const commands = [
      command("search.open", [
        { side: "right", order: 0, icon: "search" },
        { side: "right", view: "mobile", order: 10, icon: "search" },
      ]),
      command("mobile.back", { side: "left", view: "mobile", order: 10, icon: "arrow-left" }),
    ];

    const desktop = composeDefaultBar({}, commands);
    expect(desktop.left).toEqual([]);
    expect(desktop.right).toEqual([{ command: "search.open", label: undefined, icon: "search" }]);

    const mobile = composeMobileBar({}, commands);
    expect(mobile.left).toEqual([{ command: "mobile.back", label: undefined, icon: "arrow-left" }]);
    expect(mobile.right).toEqual([{ command: "search.open", label: undefined, icon: "search" }]);
  });

  test("a widget sits in the bar its placements name, and a given mobile region replaces it", () => {
    const widgets = {
      "agents.dots": { side: "center", mobile: { side: "center" } },
      "notes.clock": { side: "left" },
      "notes.mobile": { mobile: { side: "right" } },
    } as const;

    const desktop = composeDefaultBar({}, [], widgets);
    expect(desktop.center).toEqual([{ widget: "agents.dots" }]);
    expect(desktop.left).toEqual([{ widget: "notes.clock" }]);
    expect(desktop.right).toEqual([]);

    const mobile = composeMobileBar({}, [], widgets);
    expect(mobile.center).toEqual([{ widget: "agents.dots" }]);
    expect(mobile.right).toEqual([{ widget: "notes.mobile" }]);
    expect(mobile.left).toEqual([]);

    const given = composeMobileBar(
      { mobile: { center: [], left: [{ command: "a" }] } },
      [],
      widgets,
    );
    expect(given.center).toEqual([]);
    expect(given.left).toEqual([{ command: "a" }]);
    expect(given.right).toEqual([{ widget: "notes.mobile" }]);
  });

  test("treats an unknown menu id as a button", () => {
    const bar = composeDefaultBar({}, [
      command("pane.newTerminal", { side: "right", menu: "unknown-menu" }),
    ]);

    expect(bar.right).toEqual([{ command: "pane.newTerminal", label: undefined, icon: undefined }]);
  });
});
