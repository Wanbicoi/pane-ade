import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { CSS_HOOKS_SCENARIOS } from "@pane-ade/composition/css-hooks";
import { type CommandMeta, errorMessage } from "@pane-ade/sdk";
import type { CssHooksScenario } from "@pane-ade/sdk/client";
import {
  DoctorView,
  MobileAllPanes,
  MobileChip,
  MobilePreviewPane,
  type PaneGroup,
  SelectionToolbarView,
  searchCssHooks,
  UnknownPane,
  WorkspacesPane,
} from "@pane-ade/shell";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  type DoctorReport,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuCheckboxItemIndicator,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Input,
  List,
  ListItem,
  ListItemButton,
  seedStore,
  Toggle,
} from "@pane-ade/ui";
import {
  ErrorBoundary,
  type LayoutNode,
  type Notification,
  NotificationStack,
  stackOf,
  useNotifications,
} from "@pane-ade/ui/host";
import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LoadingScreen } from "../src/LoadingScreen.tsx";
import { skeleton } from "./markup.ts";
import { Shell, withClient } from "./shell.tsx";
import { boot, mobileHistory, pane, seed, type World } from "./world.ts";

/*
 * Every state docs/gen/css-hooks documents, rendered against the real runtime.
 * Shell-owned states are listed here; panes and bar entries that a pane owns
 * come from that pane's `css-hooks` fixtures through the composition root.
 */

type Section = "layout" | "entries" | "panes" | "shared";

interface ShellScenario extends Omit<CssHooksScenario, "kind" | "name" | "render"> {
  section: Section;
  name?: string;
  world?: World;
  render: () => React.ReactElement;
}

const DOCTOR_REPORT: DoctorReport = {
  version: "0.2.0",
  build: { describe: "v0.2.0-3-g1a2b3c4-dirty", commit: "1a2b3c4", dirty: true },
  changelog: [
    {
      version: "0.2.0",
      date: "2026-11-22",
      body: "### Features\n\n- **doctor:** show the install's health at a glance",
    },
  ],
  server: {
    configPath: "/home/me/.config/pane-ade/pane-ade.json",
    configDir: "/home/me/.config/pane-ade",
    databasePath: "/home/me/.local/state/pane-ade/pane-ade.db",
    host: "127.0.0.1",
    port: 4780,
    pid: 4242,
    startedAt: "2026-11-22T05:30:42.000Z",
    safeMode: false,
    upgradedFrom: null,
  },
  config: {
    checkedAt: "2026-11-22T06:01:09.000Z",
    error: "port must be a number",
    localPath: "/home/me/.config/pane-ade/pane-ade.local.json",
    localExists: false,
  },
  database: { bytes: 2_411_724, error: null },
  configFiles: [],
  themes: [
    {
      name: "rose-pine",
      scheme: "dark",
      css: "/home/me/.config/pane-ade/themes/rose-pine.css",
      exists: true,
      addons: ["/home/me/.config/pane-ade/user-panes/todo/rose-pine.css"],
      active: true,
    },
    {
      name: "dawn",
      scheme: "light",
      css: "/home/me/.config/pane-ade/themes/dawn.css",
      exists: false,
      addons: [],
      active: false,
    },
  ],
  panes: [
    { id: "terminal", source: "builtin", slot: null, loaded: true, replacedBy: null, errors: [] },
    {
      id: "explorer",
      source: "builtin",
      slot: null,
      loaded: true,
      replacedBy: "file-tree",
      errors: [],
    },
    {
      id: "file-tree",
      source: "user",
      slot: "explorer",
      loaded: true,
      replacedBy: null,
      errors: [],
    },
    {
      id: "todo",
      source: "user",
      slot: null,
      loaded: false,
      replacedBy: null,
      errors: ["skipped: bad manifest"],
    },
  ],
  logFile: "/home/you/.config/pane-ade/diagnostics.log",
};

const SPLIT: LayoutNode = {
  type: "split",
  dir: "horizontal",
  children: [stackOf("a"), stackOf("b")],
};

const FRAME = ["topbar", "pane-body"] as const;

interface BarLayout {
  left?: unknown[];
  center?: unknown[];
  right?: unknown[];
}

/** NOTE: The catalog's bar config is declared as `unknown`; this checks the shape the docs compose. */
function isBarLayout(value: unknown): value is BarLayout {
  if (typeof value !== "object" || value === null) return false;
  return ["left", "center", "right"].every((key) => {
    const region = Reflect.get(value, key);
    return region === undefined || Array.isArray(region);
  });
}

const catalogBarConfig: unknown = BUILTIN_CATALOG.panes.bar?.defaultConfig;
const DEFAULT_BAR: BarLayout = isBarLayout(catalogBarConfig) ? catalogBarConfig : {};

function barWorld(config: BarLayout): Pick<World, "dock" | "surfacePanes"> {
  return {
    surfacePanes: [pane("bar1", "bar", config)],
    dock: [{ side: "top", root: stackOf("bar1") }],
  };
}

function barWith(entry: unknown): Pick<World, "dock" | "surfacePanes"> {
  return barWorld({ left: [], center: [entry], right: [] });
}

/** NOTE: A menu entry for the entries docs; the default bar composes its own menu. */
const MENU_ENTRY = {
  icon: "plus",
  menu: [
    { command: "pane.newTerminal", label: "terminal", icon: "monitor" },
    { command: "pane.newAgents", label: "agents", icon: "users", separatorBefore: true },
  ],
};

/** The all-panes list of the mobile view: the phone's workspace, another workspace, the dock. */
const MOBILE_GROUPS: PaneGroup[] = [
  { key: "w1", title: "pane-ade", panes: [pane("m1", "workspaces"), pane("b", "gone")] },
  { key: "w2", title: "other", panes: [pane("a", "workspaces")] },
  { key: "dock", title: "Dock", panes: [pane("d1", "workspaces")] },
];

/** Two selection actions: one that runs at once, one that asks for a note first. */
const SELECTION_ACTIONS: CommandMeta[] = [
  {
    id: "probe.quote",
    title: "Quote into a chat",
    group: "probe",
    selection: {
      label: "Quote",
      icon: "message-square",
      note: {
        placeholder: "Comment on the selection",
        actions: [
          { id: "add", label: "Add" },
          { id: "send", label: "Send" },
        ],
      },
    },
  },
  {
    id: "search.selection",
    title: "Search for the selected text",
    group: "search",
    selection: { label: "Search", icon: "search" },
  },
];

const SELECTED = {
  kind: "actions",
  paneId: "a",
  selection: { text: "const answer = 42;", cite: "src/a.ts:3" },
  anchor: { left: 120, top: 80 },
} as const;

const SHELL: ShellScenario[] = [
  {
    section: "layout",
    title: "Loading screen",
    about: "Shown until config, the first snapshot and the custom stylesheet are ready.",
    world: { connected: false },
    render: () => <LoadingScreen />,
  },
  {
    section: "layout",
    title: "No workspace",
    about: "The shell before the first `pane-ade` run has created a workspace.",
    world: { workspace: false },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Empty workspace",
    world: { layout: null },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Mobile view",
    about:
      "Below 768px, or when a layout is pinned, the shell is the mobile view and `app-shell` carries " +
      '`data-shell="mobile"`. `mobile-body` holds one pane under `mobile-header`, a row with the pane\'s `pane-relations` ' +
      "and `pane-title` on the left and `mobile-header-actions` (the pane's buttons, inline or in a `...` menu) on the right; `mobile-dock` sits under it and " +
      "holds the status chips (`mobile-chips`) above `mobile-bar`, which holds back, " +
      "forward, the all-panes " +
      "button and search.",
    world: {
      shellMode: "mobile",
      panes: [pane("m1", "workspaces"), pane("m2", "workspaces")],
      mobile: mobileHistory("m2", "m1"),
    },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Mobile view, a pane best on the desktop",
    about:
      "A pane type without the `narrow` trait shows `mobile-notice` above its body, with a dismiss button; the dismissal is kept per device and pane type.",
    world: { shellMode: "mobile", panes: [pane("m1", "gone")], mobile: mobileHistory("m1") },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Mobile view, nothing on screen yet",
    about: "`mobile-empty` fills the body until a pane is chosen.",
    world: { shellMode: "mobile" },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "panes",
    name: "mobile-preview",
    title: "Mobile preview",
    about:
      "The mobile view in a phone-sized frame on the desktop: `mobile-preview` fills the pane and " +
      "`mobile-preview-frame` holds a `mobile-shell` over the workspace's shared view.",
    world: {
      panes: [pane("pv", "mobile-preview"), pane("m1", "workspaces")],
      mobile: mobileHistory("m1"),
    },
    fold: FRAME,
    render: () => withClient(<MobilePreviewPane pane={pane("pv", "mobile-preview")} />),
  },
  {
    section: "panes",
    name: "doctor",
    title: "Doctor with problems",
    about:
      "`doctor` lists a `doctor-section` per topic. A section's `data-state` is its worst row " +
      "(`ok`, `warn`, `error`) and a row that needs attention carries `data-level`. " +
      "The `Needs attention` section comes first and repeats those rows.",
    world: { panes: [pane("dr", "doctor")] },
    fold: FRAME,
    render: () => (
      <DoctorView
        state={{ status: "ready", report: DOCTOR_REPORT }}
        busy={false}
        uiOrigin="http://127.0.0.1:5173"
        onRefresh={() => {}}
      />
    ),
  },
  {
    section: "panes",
    name: "doctor",
    title: "Doctor while reading",
    about: "`doctor-message` says the report is on its way; the refresh button is disabled.",
    world: { panes: [pane("dr", "doctor")] },
    fold: FRAME,
    render: () => (
      <DoctorView state={{ status: "loading" }} busy uiOrigin="" onRefresh={() => {}} />
    ),
  },
  {
    section: "panes",
    name: "doctor",
    title: "Doctor that could not read",
    about: '`doctor-message` carries `data-state="error"` when the server did not answer.',
    world: { panes: [pane("dr", "doctor")] },
    fold: FRAME,
    render: () => (
      <DoctorView
        state={{ status: "error", message: "fetch failed" }}
        busy={false}
        uiOrigin=""
        onRefresh={() => {}}
      />
    ),
  },
  {
    section: "layout",
    title: "Mobile status chips",
    about:
      "`mobile-chip` carries `data-state`, the state the pane reports (an agent's working, blocked, " +
      "done, error or idle), and `aria-current` for the pane on screen.",
    render: () =>
      withClient(
        <div data-pane-ade-slot="mobile-chips">
          <MobileChip title="todo-fix" state="working" active onShow={() => {}} />
          <MobileChip
            title="refactor"
            state="blocked"
            label="Claude Agent"
            detail="Run bun test"
            active={false}
            onShow={() => {}}
          />
          <MobileChip title="tests" state="idle" active={false} onShow={() => {}} />
        </div>,
      ),
  },
  {
    section: "layout",
    title: "Mobile all-panes list",
    about:
      "The sheet the bar's list button opens: a `mobile-group` heading per place a pane lives (the " +
      "phone's workspace, each other workspace, the dock), then a `list-item` per pane; a pane type " +
      "without `narrow` carries a `desktop` badge and the pane on screen is `aria-current`.",
    world: {
      shellMode: "mobile",
      panes: [pane("m1", "workspaces")],
      mobile: mobileHistory("m1"),
    },
    render: () =>
      withClient(<MobileAllPanes shownPaneId="m1" groups={MOBILE_GROUPS} onClose={() => {}} />),
  },
  {
    section: "layout",
    title: "Unreadable layout",
    about:
      "A workspace whose stored layout cannot be read shows `layout-error` in place of the tree, " +
      "with the server's message and a button that resets the layout.",
    world: {
      layout: null,
      layoutError: {
        surfaceId: "w1",
        message: "layout for workspace w1 is unreadable: bad json; reset the layout to recover",
      },
    },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Split panes and a floating window",
    about:
      "`split-group` carries `data-panel-group-direction`; `pane-host` carries `aria-current` (the focused pane) and " +
      "`data-maximized`. A pane that cannot be rendered shows the unknown pane. A `floating-window` carries " +
      "`data-float-surface` and is placed by `--pane-ade-float-*` variables; it holds a layout like a workspace.",
    world: {
      panes: [pane("a", "gone"), pane("b", "workspaces")],
      layout: SPLIT,
      focused: "a",
      floats: [{ id: "f_one", root: stackOf("f"), panes: [pane("f", "workspaces")] }],
    },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Floating window with tabs and a split",
    about:
      "A `floating-window` holds the same `split-group`, `stack` and `stack-tabs` hooks as a workspace. " +
      "The tab strip of its first stack and the thin `floating-window-handle` on its frame drag the window; " +
      "`floating-window-resize` is the grip in its corner. A later window stacks above an earlier one by " +
      "`--pane-ade-float-z`.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      focused: "f1",
      floats: [
        {
          id: "f_two",
          dx: 48,
          dy: 32,
          width: 640,
          height: 400,
          root: {
            type: "split",
            dir: "horizontal",
            children: [
              { type: "stack", tabs: [{ pane: "f1" }, { pane: "f2" }], active: "f1" },
              stackOf("f3"),
            ],
          },
          panes: [pane("f1", "workspaces"), pane("f2", "workspaces"), pane("f3", "workspaces")],
        },
      ],
    },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Tabbed stack",
    about:
      "A stack with several panes shows a `stack-tabs` strip above its active pane, one " +
      '`stack-tab` per pane; `stack-tab` carries `aria-selected`. A layout tab (`data-kind="layout"`) ' +
      "is one more tab. Each tab sits in a `stack-tab-wrap` beside its `stack-tab-close` x, which " +
      "closes that tab and every pane it holds; the x is hidden when the tab has no closable pane. " +
      "A one-pane stack shows its single tab only when `layout.stack.showSingleTab` is true. A stack " +
      "whose active pane is headerless, the bar, never has a strip. The tabs scroll inside the strip, " +
      "and its right end stays in view and holds one `stack-maximize` " +
      "button that maximizes the active tab over the whole window, then one `stack-close` button " +
      "that closes the whole group; it is hidden when no tab has a closable pane.",
    world: {
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "b" },
      focused: "b",
    },
    from: "stack",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Nested layout tab",
    about:
      "A tab can hold a whole layout instead of one pane. Its `stack-tab` carries " +
      '`data-kind="layout"` and is titled by the panes it holds; while it is active, the stack ' +
      "shows a `stack-nested` wrapper around the nested layout, which draws its own splits and stacks.",
    world: {
      panes: [pane("a", "workspaces"), pane("b", "workspaces"), pane("c", "workspaces")],
      layout: {
        type: "stack",
        tabs: [
          { pane: "c" },
          {
            id: "tabs_nested",
            layout: { type: "split", dir: "horizontal", children: [stackOf("a"), stackOf("b")] },
          },
        ],
        active: "tabs_nested",
      },
      focused: "a",
    },
    from: "stack",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Tab header positions",
    about:
      "`stack` carries `data-header` (top, bottom, left or right): the stack's own override, else " +
      "the `layout.stack.header` default. Here the left stack overrides the default and the " +
      "right stack follows the configured `bottom`.",
    world: {
      panes: [
        pane("a", "workspaces"),
        pane("b", "workspaces"),
        pane("c", "workspaces"),
        pane("d", "workspaces"),
      ],
      layout: {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a", header: "left" },
          { type: "stack", tabs: [{ pane: "c" }, { pane: "d" }], active: "c" },
        ],
      },
      sections: { layout: { stack: { header: "bottom" } } },
      focused: "a",
    },
    fold: FRAME,
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Pane chrome",
    about: "Header and actions of one pane. A floating window is not maximizable.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      focused: "a",
    },
    from: "pane-host",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Pane opened by another pane",
    about:
      "A pane an open request made (a link, a review) shows an arrow back to the pane that opened it " +
      "in its header, and the pane that opened others lists them as icons; `data-state` is that pane's " +
      "status, and a click shows it.",
    world: {
      panes: [
        pane("chat", "workspaces"),
        { ...pane("r", "review", { range: "main...HEAD" }), openedBy: "chat" },
        { ...pane("e", "editor", {}), openedBy: "chat" },
      ],
      layout: { type: "split", dir: "horizontal", children: [stackOf("chat"), stackOf("r")] },
      focused: "r",
    },
    from: "pane-header",
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Arrange guide",
    about:
      "While a pane or tab group is dragged, or after the `layout.arrange` command, an `arrange-guide` " +
      "layer covers the dock. It draws each surface as an `arrange-surface` (`data-kind` workspace or dock) " +
      "holding a schematic of its layout; the panes stay mounted underneath and nothing resizes. A split is " +
      'an `arrange-frame` (`data-type="split"`) around an `arrange-split` of frames; a tab group is an ' +
      '`arrange-frame` (`data-type="stack"`) holding an ' +
      "`arrange-box` (`data-header`: where its strip sits) of an `arrange-strip` (an `arrange-grip` that drags the " +
      "whole group, the tabs, the add, position, maximize and close buttons) and an `arrange-main` with the shown " +
      "pane's `arrange-header` (title and the pane header's buttons) over its `arrange-body`. A group that shows a " +
      "layout tab draws that layout inside its body. Every drop target is an `arrange-zone` (`data-kind`: gutter " +
      "beside a group, slot between two groups, inner ring or center on a group of several tabs, content ring of a " +
      "layout tab, surface ring around a whole layout; `data-side`; `data-disabled` when it would drop inside what " +
      "is dragged; `data-collapsed` for a ring of a deeply nested frame, which grows when hovered). The `arrange-ghost` previews what the drop under the pointer makes. " +
      "The drag turns the guide on and off by itself; the `layout.arrange` command keeps it on until it is turned off.",
    world: {
      panes: [
        pane("a", "workspaces"),
        pane("b", "workspaces"),
        pane("c", "workspaces"),
        pane("d", "workspaces"),
      ],
      layout: {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" },
          {
            type: "stack",
            tabs: [
              {
                id: "tabs_group",
                layout: { type: "split", dir: "vertical", children: [stackOf("c"), stackOf("d")] },
              },
            ],
            active: "tabs_group",
          },
        ],
      },
      focused: "a",
      arrangeMode: "drag",
      paneDrag: {
        sourceId: "a",
        target: { paneId: "c", zone: "right", tabId: "tabs_group" },
        ghost: { left: 400, top: 40, width: 200, height: 300 },
      },
    },
    from: "arrange-guide",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Dragging a pane over the dock",
    about:
      "While a pane is dragged every empty dock side shows a `dock-drop` target (`data-side`); the " +
      "one under the pointer carries `data-over`. Dropping on it sends the pane to that side.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      surfacePanes: [pane("d1", "workspaces")],
      dock: [{ side: "left", root: stackOf("d1") }],
      paneDrag: { sourceId: "a", target: null, side: "bottom" },
    },
    from: "dock",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Dragging a dock pane over an empty workspace",
    about:
      "An empty workspace has no pane to drop beside, so while a pane is dragged its `layout-empty` " +
      "area carries `data-workspace-drop`, and `data-over` while the pointer is on it. Dropping makes " +
      "the pane the workspace's first stack.",
    world: {
      panes: [],
      layout: null,
      surfacePanes: [pane("d1", "workspaces")],
      dock: [{ side: "left", root: stackOf("d1") }],
      paneDrag: { sourceId: "d1", target: null, workspaceId: "w1" },
    },
    from: "dock",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Collapsed dock side",
    about:
      "A collapsed side is a thin `dock-strip` button that expands it on click. A side holding a " +
      "fixed-size pane cannot be collapsed.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      surfacePanes: [pane("d1", "workspaces")],
      dock: [{ side: "left", root: stackOf("d1"), collapsed: true }],
    },
    from: "dock",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Maximized pane",
    about:
      "A maximized pane fills the whole window: `pane-host` carries `data-maximized`, and the " +
      "dock stays mounted with its bars hidden.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      maximized: "a",
    },
    from: "pane-host",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Dock",
    about:
      "The dock persists across workspaces; its sides nest in priority order, so `dock-level` for " +
      "the first side spans the full length. `dock-side` carries `data-side` (top, bottom, left " +
      "or right) and `dock-resize` is its drag handle. A side without a pane renders nothing.",
    world: {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      surfacePanes: [pane("d1", "workspaces"), pane("d2", "workspaces"), pane("d3", "workspaces")],
      dock: [
        {
          side: "left",
          root: { type: "stack", tabs: [{ pane: "d1" }, { pane: "d2" }], active: "d1" },
        },
        { side: "bottom", root: stackOf("d3") },
        { side: "top", root: null },
        { side: "right", root: null },
      ],
    },
    from: "dock",
    fold: ["pane-body"],
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Keymap help",
    world: { showKeymapHelp: true, layout: null },
    from: "keymap-overlay",
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Keymap hints",
    about:
      "Shown while a leader sequence is pending, listing the keys that continue it. Passive: it never takes the pointer.",
    world: { pendingSequence: "ctrl+a" },
    from: "keymap-hints",
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Selection toolbar",
    about:
      "Shown under text selected in a pane, one button per command with a `selection` placement. " +
      "`data-placement` is `float` (the shell sets `left`/`top`) or `sheet` on a phone.",
    render: () =>
      withClient(
        <SelectionToolbarView
          sheet={false}
          state={SELECTED}
          actions={SELECTION_ACTIONS}
          onChoose={() => {}}
          onSubmit={() => {}}
          onCancel={() => {}}
        />,
      ),
  },
  {
    section: "layout",
    title: "Selection note",
    about:
      "An action that asks for a note replaces the buttons with a note box: the action's name, " +
      "where the selection came from, the text area and one button per choice.",
    render: () =>
      withClient(
        <SelectionToolbarView
          sheet
          state={{ ...SELECTED, kind: "note", commandId: "probe.quote" }}
          actions={SELECTION_ACTIONS}
          onChoose={() => {}}
          onSubmit={() => {}}
          onCancel={() => {}}
        />,
      ),
  },
  {
    section: "layout",
    title: "Fallback bar",
    about:
      "Shown above the workspace when no dock side shows a bar pane, so the palette and the " +
      "dock reset stay reachable.",
    world: { panes: [pane("a", "workspaces")], layout: stackOf("a") },
    from: "fallback-bar",
    render: () => <Shell />,
  },
  {
    section: "layout",
    title: "Top bar",
    about:
      "Three regions; each bar entry sits in a `bar-entry` carrying `data-entry` and `data-id`.",
    world: barWorld(DEFAULT_BAR),
    fold: ["bar-entry"],
    from: "topbar",
    render: () => <Shell />,
  },
  {
    section: "entries",
    name: "command",
    title: "Command button",
    about: "Runs a command. Without a `label` it is an icon button.",
    world: barWith({ command: "search.open", icon: "search" }),
    from: "bar-entry",
    render: () => <Shell />,
  },
  {
    section: "entries",
    name: "command",
    title: "Command button with a label",
    about: "A command that is not registered renders the button `disabled`.",
    world: barWith({ command: "no.such.command", label: "missing" }),
    from: "bar-entry",
    render: () => <Shell />,
  },
  {
    section: "entries",
    name: "workspace",
    title: "Workspace icons on the bar",
    about:
      "The `builtin.workspaces` bar widget: a `workspace-icons` row holding one `workspace-icon` button per workspace, titled with its name. The active one has `data-active` and `aria-current`.",
    world: barWith({ widget: "builtin.workspaces" }),
    from: "workspace-icon",
    render: () => <Shell />,
  },
  {
    section: "entries",
    name: "menu",
    title: "Command menu",
    about:
      "A dropdown of commands. The menu is mounted only while open, in a portal at the end of `body` (see Dropdown menu).",
    world: barWith(MENU_ENTRY),
    from: "bar-entry",
    render: () => <Shell />,
  },
  {
    section: "panes",
    name: "workspaces",
    title: "Workspaces list",
    about:
      "The header's mobile button toggles this device between the mobile and desktop layout and " +
      "carries `aria-pressed`. A row whose mobile view has a pane open shows a `workspace-mobile` " +
      "mark: a read-out, not a control.",
    world: { panes: [pane("p", "workspaces")], mobile: mobileHistory("p") },
    render: () => <WorkspacesPane />,
  },
  {
    section: "panes",
    name: "unknown",
    title: "Unsupported pane type",
    about:
      "Shown where no loaded pane provides the type; the layout entry is kept, and user panes that did not load are listed with the reason.",
    render: () => <UnknownPane type="demo" />,
  },
  {
    section: "shared",
    name: "button",
    title: "Button",
    about:
      "`data-variant`: primary, secondary, ghost, destructive, outline or default. `data-size`: xs, default or icon.",
    render: () => (
      <>
        <Button variant="primary">save</Button>
        <Button variant="ghost" size="icon" disabled>
          x
        </Button>
      </>
    ),
  },
  {
    section: "shared",
    name: "toggle",
    title: "Toggle",
    about:
      "A `button` that stays pressed. It carries the `button` slot and `data-variant` and `data-size` as Button does; " +
      'a toggle that is on has `aria-pressed="true"` (and `data-pressed`).',
    render: () => (
      <>
        <Toggle aria-label="off">off</Toggle>
        <Toggle aria-label="on" defaultPressed>
          on
        </Toggle>
      </>
    ),
  },
  {
    section: "shared",
    name: "checkbox",
    title: "Checkbox",
    about:
      "A `checkbox` slot with Base UI state attributes: `data-checked`, `data-unchecked`, " +
      "`data-indeterminate`, `data-disabled`. The box is drawn by the theme, not a native input.",
    render: () => (
      <>
        <Checkbox aria-label="open" />
        <Checkbox aria-label="checked" defaultChecked />
        <Checkbox aria-label="mixed" indeterminate />
        <Checkbox aria-label="disabled" disabled />
      </>
    ),
  },
  {
    section: "shared",
    name: "input",
    title: "Input",
    about: "A text field. Style `:focus` and `::placeholder` on the `input` slot.",
    render: () => (
      <>
        <Input aria-label="name" placeholder="placeholder" />
        <Input aria-label="filled" defaultValue="value" />
      </>
    ),
  },
  {
    section: "shared",
    name: "badge",
    title: "Badge",
    about:
      "`data-variant`: default, primary, neutral, success, warning, danger or muted. A pane maps its own states onto these tones.",
    render: () => (
      <>
        <Badge variant="neutral">neutral</Badge>
        <Badge variant="primary">primary</Badge>
        <Badge variant="success">success</Badge>
        <Badge variant="warning">warning</Badge>
        <Badge variant="danger">danger</Badge>
        <Badge variant="muted">muted</Badge>
      </>
    ),
  },
  {
    section: "shared",
    name: "card",
    title: "Card",
    render: () => (
      <Card>
        <CardHeader>title</CardHeader>
        <CardBody>body</CardBody>
      </Card>
    ),
  },
  {
    section: "shared",
    name: "list",
    title: "List",
    about:
      "A column of rows. A row is a `list-item` holding a `list-item-button` (its main click target) " +
      "and trailing buttons. `aria-current` marks the current row; a pane may add `data-state`.",
    render: () => (
      <List>
        <ListItem>
          <ListItemButton>row</ListItemButton>
        </ListItem>
        <ListItem active>
          <ListItemButton>active row</ListItemButton>
          <Button variant="ghost" size="icon" aria-label="action">
            x
          </Button>
        </ListItem>
      </List>
    ),
  },
  {
    section: "shared",
    name: "dropdown-menu",
    title: "Dropdown menu",
    about:
      "The popup is mounted only while open, in a portal at the end of `body`, so it is not a " +
      "descendant of `app-shell`; select it on its own slot. Base UI state attributes " +
      "(`data-open`, `data-highlighted`, `data-disabled`) are preserved. A pane header's menu " +
      "wraps each item's icon in `menu-item-icon`; a checkable item carries `data-checked` while " +
      "on, and the theme paints its icon like a pressed button.",
    from: "menu-positioner",
    render: () => (
      <DropdownMenu open>
        <DropdownMenuTrigger>pane</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>terminal</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>editor</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked>
            <span data-pane-ade-slot="menu-item-icon">
              <Icon name="eye" />
            </span>
            <DropdownMenuCheckboxItemIndicator>
              <Icon name="check" />
            </DropdownMenuCheckboxItemIndicator>
            show hidden files
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={false}>
            <span data-pane-ade-slot="menu-item-icon">
              <Icon name="wrap-text" />
            </span>
            word wrap
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
  {
    section: "shared",
    name: "error-boundary",
    title: "Pane failed to render",
    render: () => failed({ label: "editor" }),
  },
  {
    section: "shared",
    name: "error-boundary",
    title: "Bar entry failed to render",
    render: () => failed({ label: "agents", inline: true }),
  },
  {
    section: "shared",
    name: "shell-boundary",
    title: "Shell failed to render",
    about:
      "The root fallback for a shell crash: a full-page message and a reload button, using the same error-boundary slots as a pane.",
    render: () =>
      failed({ label: "pane-ade", title: "pane-ade failed to render", retryLabel: "reload app" }),
  },
  {
    section: "shared",
    name: "notification",
    title: "Toast notifications",
    about:
      "The global stack, bottom-right by default. An error with a details body, a count and an action, then a warning. Custom CSS may move the stack by overriding its slot.",
    seed: () => {
      const items: Notification[] = [
        {
          id: "toast_error",
          key: "error",
          message: "Could not open the file",
          details: "Could not open the file: permission denied",
          severity: "error",
          count: 2,
          createdAt: 0,
          expiresAt: null,
          action: { label: "Retry", run: () => {} },
        },
        {
          id: "toast_warning",
          key: "warning",
          message: "Terminal list is stale",
          details: null,
          severity: "warning",
          count: 1,
          createdAt: 0,
          expiresAt: null,
        },
      ];
      seedStore(useNotifications, { items });
    },
    render: () => <NotificationStack />,
  },
];

/** NOTE: An error boundary in its caught state; server rendering never reaches that on its own. */
function failed(props: {
  label: string;
  inline?: boolean;
  title?: string;
  retryLabel?: string;
}): React.ReactElement {
  const boundary = new ErrorBoundary({ ...props, children: null });
  boundary.state = { error: new Error("something went wrong") };
  const rendered = boundary.render();
  if (!isValidElement(rendered)) throw new Error("the error boundary rendered no element");
  return rendered;
}

interface Rendered {
  section: Section;
  name: string | null;
  title: string;
  about: string | null;
  html: string;
  slots: string[];
}

function run(
  section: Section,
  name: string | null,
  scenario: Pick<CssHooksScenario, "title" | "about" | "seed" | "render" | "fold" | "from">,
  world: World,
): Rendered {
  seed(world);
  scenario.seed?.();
  try {
    const { html, slots } = skeleton(renderToStaticMarkup(withClient(scenario.render())), {
      fold: scenario.fold,
      from: scenario.from,
    });
    return {
      section,
      name,
      title: scenario.title,
      about: scenario.about ?? null,
      html,
      slots: [...slots],
    };
  } catch (error) {
    throw new Error(`css-hooks scenario "${scenario.title}" failed: ${errorMessage(error)}`);
  }
}

export function renderAll(): Rendered[] {
  boot();
  const out: Rendered[] = [];
  for (const scenario of SHELL) {
    out.push(run(scenario.section, scenario.name ?? null, scenario, scenario.world ?? {}));
  }
  for (const scenario of [...CSS_HOOKS_SCENARIOS, ...searchCssHooks]) {
    const section = scenario.kind === "pane" ? "panes" : "entries";
    out.push(run(section, scenario.name, scenario, {}));
  }
  return out;
}
