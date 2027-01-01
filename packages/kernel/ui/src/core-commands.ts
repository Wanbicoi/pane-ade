import {
  colorSchemeModeOf,
  folderName,
  layoutTabDefaultTitle,
  layoutTabHolding,
  nextColorSchemeMode,
  nextThemePreview,
  paneOfTab,
  readShowSingleTab,
  type StackHeader,
  stackHolding,
  steppableStack,
  tabKey,
  themeNamesOf,
} from "@pane-ade/core";
import type { CommandHandler } from "@pane-ade/sdk/client";
import { clientState } from "./active.ts";
import { closePanes } from "./close.ts";
import { namedHost } from "./hosts.ts";
import { openAllPanes, stepMobileView, toggleMobileView } from "./mobile.ts";
import { notify, reportError } from "./notifications.ts";
import { addWorkspaceByPick } from "./pick-folder.ts";
import { promptName } from "./prompt-name.ts";
import { SEARCH_PANE_TYPE } from "./store.ts";
import { shownRoots } from "./surfaces.ts";
import { trpcSend } from "./trpc.ts";
import { paneTitle, workbench } from "./workbench.ts";

function focusedPane() {
  const state = clientState();
  return (
    state.panes.find((pane) => pane.id === state.focusedPaneId) ??
    state.surfacePanes.find((pane) => pane.id === state.focusedPaneId)
  );
}

// @unit ui.focused-layout-pane The pane stack, tab and split commands act on
// The focused pane, wherever it sits: a float has stacks like a workspace. Commands run from the
// palette find focus on the palette itself, so they fall back to the last pane that was focused
// before it.
function focusedLayoutPane(): { id: string } | undefined {
  const state = clientState();
  const focused = state.focusedPaneId;
  const pane = [...state.panes, ...state.surfacePanes].find((entry) => entry.id === focused);
  if (focused !== null && pane?.type !== SEARCH_PANE_TYPE) return { id: focused };
  return state.lastWorkFocusId === null ? undefined : { id: state.lastWorkFocusId };
}

// The maximized tab a split runs in; the server keeps the split inside it. See `pane.split`'s `within`.
function maximizedWithin(): string | undefined {
  return clientState().maximizedId ?? undefined;
}

function focusedTab() {
  const state = clientState();
  const focusedPaneId = focusedLayoutPane()?.id;
  if (!focusedPaneId) return null;
  const stack =
    shownRoots(state, state.activeWorkspaceId)
      .map((root) => stackHolding(root, focusedPaneId))
      .find((found) => found !== null) ?? null;
  return stack ? { paneId: focusedPaneId, tabs: stack.tabs } : null;
}

// @unit ui.steppable-strip Find the strip the tab commands step or move
// The nearest strip around the focused pane that has a second tab, so a pane in a split tab uses the
// strip holding that tab; `key` names the tab to step from or move, and `paneId` the focused pane.
function steppableStrip() {
  const paneId = focusedLayoutPane()?.id;
  if (paneId === undefined) return undefined;
  const state = clientState();
  // @call core.steppable-stack Find the strip to step
  const found = steppableStack(shownRoots(state, state.activeWorkspaceId), paneId);
  return found && { ...found, paneId };
}

// @unit ui.step-tab Activate and focus the tab before or after the focused one
// Wraps at either end; with no strip to step it does nothing.
function stepTab(direction: 1 | -1): void {
  // @call ui.steppable-strip Find the strip to step
  const found = steppableStrip();
  if (!found) return;
  const { tabs } = found.stack;
  const index = tabs.findIndex((entry) => tabKey(entry) === found.key);
  const next = tabs[(index + direction + tabs.length) % tabs.length];
  const nextId = next && paneOfTab(next);
  if (nextId === undefined) return;
  trpcSend("pane.activate", { paneId: nextId });
  clientState().focus(nextId);
}

function setHeader(header: StackHeader | null): void {
  const tab = focusedTab();
  if (tab) trpcSend("pane.setStackHeader", { paneId: tab.paneId, header });
}

// @unit ui.rename-pane Name the focused pane, or give it back its live or type title
// Asks for the focused pane's own name, suggesting the name it has now; an empty answer clears
// it, so the pane shows its live or type title again.
async function renamePane(): Promise<void> {
  const state = clientState();
  const focusedId = focusedLayoutPane()?.id;
  const pane = [...state.panes, ...state.surfacePanes].find((entry) => entry.id === focusedId);
  if (!pane) return;
  // @call ui.prompt-name Ask for the pane name
  const answer = await promptName("rename pane", pane.title ?? "", "shows its live or type title");
  if (!answer) return;
  // @call server.app-rename-pane Store or clear the pane's name
  trpcSend("pane.rename", { paneId: pane.id, title: answer.name });
}

// @unit ui.rename-tab Name the focused pane's tab, or give it back its derived name
// Asks for the tab's own name, suggesting the name it has now; an empty answer clears the
// name, so the tab follows its pane again. The pane's live title is only known to components,
// so an unnamed tab's prompt starts empty.
async function renameTab(): Promise<void> {
  const tab = focusedTab();
  const state = clientState();
  const pane = [...state.panes, ...state.surfacePanes].find((entry) => entry.id === tab?.paneId);
  if (!tab || !pane) return;
  const own = tab.tabs.find((entry) => "pane" in entry && entry.pane === pane.id);
  // @call ui.prompt-name Ask for the tab name
  const answer = await promptName("rename tab", own?.title ?? "", "follows its pane");
  if (!answer) return;
  // @call server.app-rename-tab Store or clear the tab's name
  trpcSend("pane.renameTab", { paneId: pane.id, title: answer.name });
}

// @unit ui.rename-layout-tab Name the layout tab around the focused pane, or give it back its derived name
async function renameLayoutTab(): Promise<void> {
  const focused = focusedLayoutPane();
  const state = clientState();
  if (!focused) return;
  const roots = shownRoots(state, state.activeWorkspaceId);
  const tab = roots.map((root) => layoutTabHolding(root, focused.id)).find((found) => found);
  if (!tab) {
    reportError("the focused pane is in no layout tab", {
      severity: "warning",
      source: "tab.renameLayout",
    });
    return;
  }
  const titleOf = (id: string): string => {
    const pane = [...state.panes, ...state.surfacePanes].find((entry) => entry.id === id);
    return pane ? paneTitle(pane) : id;
  };
  // @call ui.prompt-name Ask for the layout tab name
  const answer = await promptName("rename layout tab", layoutTabDefaultTitle(tab, titleOf));
  if (!answer) return;
  // @call server.app-rename-layout-tab Store the name
  trpcSend("pane.renameLayoutTab", { paneId: focused.id, title: answer.name });
}

// @unit ui.rename-workspace Name the active workspace, or give it back its folder name
async function renameWorkspace(): Promise<void> {
  const { workspaces, activeWorkspaceId } = clientState();
  const workspace = workspaces.find((entry) => entry.id === activeWorkspaceId);
  if (!workspace) return;
  // @call core.folder-name Suggest the folder name the server restores on null
  // @call ui.prompt-name Ask for the workspace name
  const answer = await promptName("rename workspace", folderName(workspace.path));
  if (!answer) return;
  // @call workspace.rename Store the name
  trpcSend("workspace.rename", { workspaceId: workspace.id, name: answer.name });
}

// @unit ui.set-workspace-icon Pick the icon the active workspace shows on the bar
// The picker offers only `WORKSPACE_ICONS`, the names every theme draws, so the bar never shows a blank square.
async function setWorkspaceIcon(): Promise<void> {
  const { workspaces, activeWorkspaceId } = clientState();
  const workspace = workspaces.find((entry) => entry.id === activeWorkspaceId);
  if (!workspace) return;
  // @call ui.pick Choose an icon from the theme icons
  const chosen = await workbench.pick({
    kind: "icon",
    options: { current: workspace.icon, placeholder: "workspace icon" },
  });
  if (!chosen || typeof chosen.value !== "string") return;
  // @call workspace.set-icon Store the icon
  trpcSend("workspace.setIcon", { workspaceId: workspace.id, icon: chosen.value });
}

// @unit ui.nest-next-tab Nest the tab after the focused one with the focused pane
// The next tab must be a plain pane; the pair becomes one layout tab of the stack.
function nestNextTab(): void {
  const tab = focusedTab();
  if (!tab) return;
  const index = tab.tabs.findIndex((entry) => tabKey(entry) === tab.paneId);
  const next = tab.tabs[index + 1];
  if (next && "pane" in next) {
    trpcSend("pane.move", { paneId: next.pane, targetId: tab.paneId, zone: "nest" });
  }
}

// @unit ui.shift-tab Move the focused tab one place along its strip
// The tab is the focused pane's own, or the layout tab around it when its own strip has one tab.
function shiftTab(delta: 1 | -1): void {
  // @call ui.steppable-strip Find the strip to move along
  const found = steppableStrip();
  if (!found) return;
  const layoutTabId = found.key === found.paneId ? undefined : found.key;
  trpcSend("pane.moveTab", { paneId: found.paneId, delta, layoutTabId });
}

// @unit ui.commands Dispatch shell commands
// Pane and workspace commands that only need the kernel store live
// here; pane commands and DOM-heavy shell commands are composed on top.
export const CORE_COMMANDS: Readonly<Record<string, CommandHandler>> = {
  // @call ui.toggle-mobile-view Pin the other layout
  "shell.toggleMobileView": toggleMobileView,
  // @call ui.mobile-step Go back one stop in the mobile view
  "mobile.back": (args) => stepMobileView("back", args),
  // @call ui.mobile-step Go forward one stop in the mobile view
  "mobile.forward": (args) => stepMobileView("forward", args),
  // @call ui.open-all-panes Open the list of every pane
  "mobile.allPanes": openAllPanes,
  "pane.toggleMax": () => {
    const pane = focusedLayoutPane();
    if (pane) clientState().toggleMax(pane.id);
  },
  "pane.close": () => {
    const pane = focusedPane();
    // @call ui.close-panes Close it and show the pane focus returns to
    if (pane) closePanes([pane.id]);
  },
  // @unit ui.close-all-panes Close every closable workspace pane, in every workspace
  // @call server.app-close-all-panes Ask the server to close them
  "pane.closeAllPanes": () => trpcSend("pane.closeAll", {}),
  // @unit ui.close-workspace-panes Close every closable pane in the active workspace
  // @call server.app-close-all-panes Ask the server to close them
  "workspace.closePanes": () => {
    const { activeWorkspaceId } = clientState();
    if (activeWorkspaceId) trpcSend("pane.closeAll", { surfaceId: activeWorkspaceId });
  },
  "pane.splitDown": () => {
    const pane = focusedLayoutPane();
    if (pane)
      trpcSend("pane.split", { paneId: pane.id, dir: "vertical", within: maximizedWithin() });
  },
  "pane.splitRight": () => {
    const pane = focusedLayoutPane();
    if (pane)
      trpcSend("pane.split", { paneId: pane.id, dir: "horizontal", within: maximizedWithin() });
  },
  "tab.next": () => stepTab(1),
  "tab.prev": () => stepTab(-1),
  "tab.moveNext": () => shiftTab(1),
  "tab.movePrev": () => shiftTab(-1),
  "tab.new": () => {
    const tab = focusedTab();
    if (tab) trpcSend("pane.addTab", { paneId: tab.paneId });
  },
  "tab.close": () => {
    const tab = focusedTab();
    // @call ui.close-panes Close it and show the pane focus returns to
    if (tab) closePanes([tab.paneId]);
  },
  "tab.rename": () => {
    renameTab().catch((error: unknown) => reportError(error, { source: "tab.rename" }));
  },
  "pane.rename": () => {
    renamePane().catch((error: unknown) => reportError(error, { source: "pane.rename" }));
  },
  "tab.renameLayout": () => {
    renameLayoutTab().catch((error: unknown) => reportError(error, { source: "tab.renameLayout" }));
  },
  "workspace.rename": () => {
    renameWorkspace().catch((error: unknown) => reportError(error, { source: "workspace.rename" }));
  },
  "workspace.setIcon": () => {
    setWorkspaceIcon().catch((error: unknown) =>
      reportError(error, { source: "workspace.setIcon" }),
    );
  },
  "stack.nest": nestNextTab,
  "stack.unnest": () => {
    const tab = focusedTab();
    if (tab) trpcSend("pane.unnest", { paneId: tab.paneId });
  },
  // @unit ui.arrange-toggle Turn the layout guide on, or off, until the user turns it off
  // The explicit mode stays on: a click on a zone opens a pane there, and a drag rearranges.
  "layout.arrange": () => {
    const state = clientState();
    state.setArrangeMode(state.arrangeMode === "explicit" ? "off" : "explicit");
  },
  // @unit ui.toggle-single-tab Show or hide the strip of a one-tab group until reload
  // Flips the value `layout.stack.showSingleTab` has now. Runtime only: nothing is saved, so a reload
  // returns to the configured value.
  "stack.toggleSingleTab": () => {
    const state = clientState();
    const shown = state.showSingleTabOverride ?? readShowSingleTab(state.config?.sections);
    state.setShowSingleTabOverride(!shown);
  },
  "stack.headerTop": () => setHeader("top"),
  "stack.headerBottom": () => setHeader("bottom"),
  "stack.headerLeft": () => setHeader("left"),
  "stack.headerRight": () => setHeader("right"),
  "stack.headerDefault": () => setHeader(null),
  "dock.toggleCollapse": () => trpcSend("dock.toggleCollapse", undefined),
  "layout.reset": () => trpcSend("dock.reset", undefined),
  "workspace.next": () => cycleWorkspace(1),
  "workspace.prev": () => cycleWorkspace(-1),
  // @call ui.add-workspace-by-pick Pick a folder and add it
  "workspace.add": (args) => {
    // `args.host` names the host the workspace runs on; without it the user picks one (or gets the default).
    addWorkspaceByPick(namedHost(args?.host)).catch((error: unknown) =>
      reportError(error, { source: "workspace.add" }),
    );
  },
  "workspace.activateSlot": (args) => {
    const state = clientState();
    const index = Number(args?.index ?? 0);
    const workspace = state.workspaces[index - 1];
    if (workspace) trpcSend("workspace.activate", { workspaceId: workspace.id });
  },
  // @unit ui.close-all-floats Close every closable float pane and delete the floats that cannot be read
  // @call server.app-close-all-floats Ask the server to close them
  "floating.closeAll": () => trpcSend("float.closeAll", undefined),
  "theme.cycle": cycleColorScheme,
  "theme.try": tryNextTheme,
  "keymap.showHelp": () => clientState().setShowKeymapHelp(true),
};

// @unit ui.cycle-color-scheme Step the color mode through system, light and dark
// The server stores the new mode and pushes it back, so every client follows.
function cycleColorScheme(): void {
  const mode = colorSchemeModeOf(clientState().config?.sections.ui);
  const next = nextColorSchemeMode(mode);
  // @call server.save-color-scheme Ask the server to store the next mode
  trpcSend("ui.setColorScheme", { mode: next });
  notify({ severity: "info", key: `theme.cycle.${next}`, message: `Color scheme: ${next}` });
}

// @unit ui.try-theme Preview the next configured theme until reload
// Runtime only: nothing is saved, so a reload or the step past the last theme
// shows the configured theme again.
function tryNextTheme(): void {
  const state = clientState();
  const names = themeNamesOf(state.config?.sections.ui);
  const next = nextThemePreview(names, state.themePreview);
  state.setThemePreview(next);
  notify({ severity: "info", key: "theme.try", message: previewMessage(names, next) });
}

function previewMessage(names: readonly string[], preview: string | null): string {
  if (preview !== null)
    return `Theme preview: ${preview} (${names.indexOf(preview) + 1}/${names.length})`;
  if (names.length === 0) return "No themes configured";
  return "Theme preview off: back to the configured theme";
}

// @unit ui.cycle-workspace Cycle through workspaces
function cycleWorkspace(direction: 1 | -1): void {
  const state = clientState();
  const { activeWorkspaceId } = state;
  const { workspaces } = state;
  if (workspaces.length === 0) return;
  const index = workspaces.findIndex((workspace) => workspace.id === activeWorkspaceId);
  const next = index < 0 ? 0 : (index + direction + workspaces.length) % workspaces.length;
  const target = workspaces[next];
  if (target && target.id !== activeWorkspaceId) {
    trpcSend("workspace.activate", { workspaceId: target.id });
  }
}
