import type { CommandMeta } from "@pane-ade/sdk";

// @unit terminal.pane-terminal-commands Commands
export const terminalCommands: readonly CommandMeta[] = [
  {
    // @call terminal.cmd-new-terminal pane.newTerminal — New terminal pane
    id: "pane.newTerminal",
    title: "New terminal pane",
    group: "pane",
    keywords: ["shell", "pty", "create"],
    bar: { side: "right", menu: "new-pane", order: 10, label: "terminal", icon: "monitor" },
  },
  {
    id: "pane.newList",
    title: "New terminal panes list",
    group: "pane",
    keywords: ["panes", "list", "jump"],
    bar: {
      side: "right",
      menu: "new-pane",
      order: 13,
      label: "terminal panes",
      icon: "list",
    },
  },
  // @unit terminal.pane-list-commands Commands
  {
    // NOTE: The list pane's commands: this unit spans only this element, so both are called here.
    // @call terminal.cmd-new-list pane.newList — New terminal panes list
    // @call terminal.cmd-focus-list pane.focusList — Focus terminal panes list
    id: "pane.focusList",
    title: "Focus terminal panes list",
    group: "pane",
    keywords: ["list", "jump"],
  },
  {
    // @call terminal.cmd-restart terminal.restart — Restart focused terminal
    id: "terminal.restart",
    title: "Restart focused terminal",
    group: "terminal",
    keywords: ["shell", "respawn"],
  },
];
