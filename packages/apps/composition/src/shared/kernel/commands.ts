import type { CommandMeta, CommandValidator } from "@pane-ade/core/commands";
import { workspaceCommands, workspaceCommandValidators } from "@pane-ade/workspace/commands";

/*
 * Command declarations owned by the kernel. Pane commands come from the
 * generated registry; these are the ones the shell and the workspace domain
 * contribute directly.
 */
const CORE_COMMANDS: readonly CommandMeta[] = [
  {
    id: "search.open",
    title: "Open search",
    group: "search",
    keywords: ["find", "palette", "files", "panes", "workspaces", "agents"],
    toolbar: "palette",
    bar: [
      { side: "right", order: 0, icon: "search" },
      { side: "right", view: "mobile", order: 10, icon: "search" },
    ],
  },
  {
    id: "search.selection",
    title: "Search for the selected text",
    group: "search",
    keywords: ["find", "selection", "grep", "text"],
    selection: { order: 50, label: "Search", icon: "search" },
  },
  {
    id: "search.workspaces",
    title: "Go to workspace",
    group: "search",
    keywords: ["switch", "workspace", "project"],
    bar: { side: "left", order: 0, label: "workspaces", icon: "folder-tree" },
  },
  {
    id: "search.toggleHidden",
    title: "Toggle hidden files in search",
    group: "search",
    keywords: ["dotfiles", "ignored", "hidden"],
  },
  {
    id: "search.toggleWithin",
    title: "Limit text search to the results' files",
    group: "search",
    keywords: ["grep", "within", "results", "limit"],
  },
  {
    id: "pane.new",
    title: "New pane of a type",
    group: "pane",
    keywords: ["create", "open", "type", "place", "tab", "split"],
  },
  {
    id: "pane.newWorkspaces",
    title: "New workspaces pane",
    group: "pane",
    keywords: ["projects", "list"],
    bar: { side: "right", menu: "new-pane", order: 14, label: "workspaces", icon: "folder-tree" },
  },
  {
    id: "pane.newDoctor",
    title: "Doctor",
    group: "pane",
    keywords: ["health", "troubleshoot", "version", "changelog", "config", "theme", "diagnostics"],
    bar: { side: "right", menu: "new-pane", order: 16, label: "doctor", icon: "stethoscope" },
  },
  {
    id: "pane.newMobilePreview",
    title: "Mobile preview pane",
    group: "pane",
    keywords: ["mobile", "phone", "preview", "narrow"],
    bar: {
      side: "right",
      menu: "new-pane",
      order: 15,
      label: "mobile preview",
      icon: "smartphone",
    },
  },
  {
    id: "mobile.back",
    title: "Mobile view: go back one stop",
    group: "layout",
    keywords: ["mobile", "phone", "history", "previous"],
    bar: { side: "left", view: "mobile", order: 10, icon: "arrow-left" },
  },
  {
    id: "mobile.forward",
    title: "Mobile view: go forward one stop",
    group: "layout",
    keywords: ["mobile", "phone", "history", "next"],
    bar: { side: "left", view: "mobile", order: 20, icon: "arrow-right" },
  },
  {
    id: "mobile.allPanes",
    title: "Mobile view: list all panes",
    group: "layout",
    keywords: ["mobile", "phone", "panes", "list", "switch"],
    bar: { side: "right", view: "mobile", order: 0, icon: "list" },
  },
  {
    id: "shell.toggleMobileView",
    title: "Switch between the mobile and desktop view",
    group: "layout",
    keywords: ["mobile", "phone", "narrow", "desktop", "responsive"],
  },
  {
    id: "theme.cycle",
    title: "Cycle color scheme (system, light, dark)",
    group: "theme",
    keywords: ["theme", "dark", "light", "mode", "appearance", "color"],
  },
  {
    id: "theme.try",
    title: "Try the next theme (until reload)",
    group: "theme",
    keywords: ["theme", "preview", "css", "try", "style", "appearance"],
  },
  {
    id: "pane.toggleMax",
    title: "Toggle focused pane maximized",
    group: "pane",
    keywords: ["maximize", "restore", "fullscreen"],
  },
  {
    id: "pane.close",
    title: "Close focused pane",
    group: "pane",
    keywords: ["kill", "remove"],
  },
  {
    id: "pane.closeAllPanes",
    title: "Close all panes",
    group: "pane",
    keywords: ["kill", "remove", "clear", "every", "workspaces"],
  },
  {
    id: "workspace.closePanes",
    title: "Close all panes in current workspace",
    group: "workspace",
    keywords: ["kill", "remove", "clear", "current"],
  },
  {
    id: "pane.splitDown",
    title: "Split focused pane down",
    group: "pane",
    keywords: ["vertical", "below", "row"],
  },
  {
    id: "pane.splitRight",
    title: "Split focused pane right",
    group: "pane",
    keywords: ["horizontal", "beside", "column"],
  },
  {
    id: "tab.next",
    title: "Next tab in the focused stack",
    group: "tab",
    keywords: ["switch", "cycle", "forward"],
  },
  {
    id: "tab.prev",
    title: "Previous tab in the focused stack",
    group: "tab",
    keywords: ["switch", "cycle", "back"],
  },
  {
    id: "tab.moveNext",
    title: "Move focused tab later",
    group: "tab",
    keywords: ["reorder", "right", "forward"],
  },
  {
    id: "tab.movePrev",
    title: "Move focused tab earlier",
    group: "tab",
    keywords: ["reorder", "left", "back"],
  },
  {
    id: "tab.new",
    title: "New tab beside the focused pane",
    group: "tab",
    keywords: ["duplicate", "add"],
  },
  {
    id: "tab.close",
    title: "Close focused tab",
    group: "tab",
    keywords: ["remove", "kill"],
  },
  {
    id: "tab.rename",
    title: "Rename focused tab",
    group: "tab",
    keywords: ["name", "title", "label"],
  },
  {
    id: "pane.rename",
    title: "Rename focused pane",
    group: "pane",
    keywords: ["name", "title", "label"],
  },
  {
    id: "tab.renameLayout",
    title: "Rename the layout tab around the focused pane",
    group: "tab",
    keywords: ["name", "title", "label", "group", "nested"],
  },
  {
    id: "stack.nest",
    title: "Nest the next tab with the focused pane",
    group: "stack",
    keywords: ["group", "split", "layout", "tab"],
  },
  {
    id: "stack.unnest",
    title: "Unnest the layout tab around the focused pane",
    group: "stack",
    keywords: ["ungroup", "flatten", "layout", "tab"],
  },
  {
    id: "stack.headerTop",
    title: "Tab header on the top of the focused stack",
    group: "stack",
    keywords: ["tabs", "position", "top"],
  },
  {
    id: "stack.headerBottom",
    title: "Tab header on the bottom of the focused stack",
    group: "stack",
    keywords: ["tabs", "position", "bottom"],
  },
  {
    id: "stack.headerLeft",
    title: "Tab header on the left of the focused stack",
    group: "stack",
    keywords: ["tabs", "position", "left"],
  },
  {
    id: "stack.headerRight",
    title: "Tab header on the right of the focused stack",
    group: "stack",
    keywords: ["tabs", "position", "right"],
  },
  {
    id: "stack.headerDefault",
    title: "Tab header of the focused stack back to the default",
    group: "stack",
    keywords: ["tabs", "position", "reset", "clear"],
  },
  {
    id: "layout.arrange",
    title: "Arrange the layout: drop or click to place panes and tab groups",
    group: "layout",
    keywords: [
      "arrange",
      "rearrange",
      "layout",
      "move",
      "drop",
      "guide",
      "group",
      "split",
      "close",
    ],
    bar: { side: "right", order: 98, icon: "layout-dashboard" },
  },
  {
    id: "stack.toggleSingleTab",
    title: "Show or hide the strip of one-tab groups (until reload)",
    group: "stack",
    keywords: ["tabs", "strip", "single", "header", "group", "showSingleTab"],
    bar: { side: "right", order: 99, icon: "panel-top" },
  },
  {
    id: "dock.toggleCollapse",
    title: "Collapse or expand the dock",
    group: "layout",
    keywords: ["dock", "fold", "hide", "show", "sides"],
    bar: { side: "right", order: 100, icon: "panel-left-close" },
  },
  {
    id: "layout.reset",
    title: "Reset the dock to its configured layout",
    group: "layout",
    keywords: ["dock", "default", "restore", "sizes"],
    bar: { side: "right", order: 101, icon: "rotate-ccw" },
  },
  {
    id: "pane.focusWorkspaces",
    title: "Focus workspaces pane",
    group: "pane",
    keywords: ["projects"],
  },
  {
    id: "floating.closeAll",
    title: "Close all floating panes",
    group: "floating",
    keywords: ["windows", "cleanup"],
  },
  {
    id: "keymap.showHelp",
    title: "Show keymap help",
    group: "keymap",
    keywords: ["shortcuts", "keys", "leader"],
  },
];

export const KERNEL_COMMANDS: readonly CommandMeta[] = [...CORE_COMMANDS, ...workspaceCommands];

export const KERNEL_VALIDATORS: Readonly<Record<string, CommandValidator>> = {
  ...workspaceCommandValidators,
};
