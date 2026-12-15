import { paneSurfaceKind } from "@pane-ade/core";
import {
  clientState,
  closePanes,
  shellWorkspaceId,
  trpcSend,
  useClient,
  useClientState,
} from "@pane-ade/ui";
import {
  ErrorBoundary,
  findLayoutTab,
  type LayoutNode,
  maximizableRoots,
  paneOfTab,
  panesOf,
  readKeepMounted,
  readKeepMountedMinutes,
  readShowSingleTab,
  readStackHeaderDefault,
  type StackHeader,
  type Tab,
  tabKey,
} from "@pane-ade/ui/host";
import {
  Activity,
  Fragment,
  type ReactElement,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
} from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { openPaneOnSurface } from "./arrange-open.ts";
import { closablePanes, closeGroup } from "./close-group.ts";
import { startKeptPanesExpiry, useKeptPanes } from "./kept-panes.ts";
import { PaneHost } from "./PaneHost.tsx";
import { dragAllowsSideDrops } from "./pane-drag.ts";
import { StackClose } from "./StackClose.tsx";
import { StackMaximize } from "./StackMaximize.tsx";
import { TabLabel } from "./TabLabel.tsx";
import { paneTabId, tabIndexForKey } from "./tab-nav.ts";

// The panel library clips each group and panel with an inline overflow; a theme that lets
// overlays (drop targets, resize grips) spill into its gutters sets this variable instead.
const SPLIT_STYLE = { overflow: "var(--pane-ade-split-overflow, hidden)" } as const;

const setLayoutResizing = (resizing: boolean): void => {
  clientState().setLayoutResizing(resizing);
};

// @unit client.empty-layout Show a workspace with no panes, and take a dragged dock pane
// An empty layout has no pane to drop beside, so while a pane is dragged the
// whole area is a drop target that makes the pane the workspace's first stack.
function EmptyLayout(): ReactElement {
  const client = useClient();
  const workspaceId = useClientState(shellWorkspaceId);
  // A fixed-size pane (the bar) is never offered an empty workspace.
  const open = useClientState((s) =>
    dragAllowsSideDrops(s, (type) => client.panes[type]?.traits?.fixedSize),
  );
  const explicit = useClientState((s) => s.arrangeMode === "explicit");
  const over = useClientState(
    (s) => s.paneDrag?.workspaceId === workspaceId && workspaceId !== null,
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a click opens a pane only while arranging, which is a pointer-only mode
    <div
      data-pane-ade-slot="layout-empty"
      data-workspace-drop={open ? (workspaceId ?? undefined) : undefined}
      data-over={over || undefined}
      data-arranging={explicit || undefined}
      onClick={explicit && workspaceId !== null ? () => openPaneOnSurface(workspaceId) : undefined}
    >
      no panes — add one from the toolbar
    </div>
  );
}

interface LayoutViewProps {
  node: LayoutNode | null | undefined;
  path?: string;
  /**
   * What dragging may do here: `all` (move, split and group as tabs), `tabs` (reorder tabs and move
   * between stacks only) or `none`.
   */
  drag?: "all" | "tabs" | "none";
  /** True when the node is a child of a split: a one-tab group there may show its strip. */
  inSplit?: boolean;
}

// @unit client.layout-view Render the split layout tree (headless)
export function LayoutView({
  node,
  path = "root",
  drag = "all",
  inSplit = false,
}: LayoutViewProps): ReactElement {
  if (!node) {
    return <EmptyLayout />;
  }

  if (node.type === "stack") {
    return (
      <StackView
        tabs={node.tabs}
        active={node.active}
        header={node.header}
        drag={drag}
        path={path}
        inSplit={inSplit}
      />
    );
  }

  return (
    <PanelGroup
      key={path}
      direction={node.dir}
      autoSaveId={`pane-ade-${path}`}
      data-pane-ade-slot="split-group"
      style={SPLIT_STYLE}
    >
      {node.children.map((child, index) => (
        // A panel is named by its tree position, not its tabs: the library saves a split's sizes
        // under its panel ids, so a tab added or closed in a stack keeps the sizes and the panel.
        // biome-ignore lint/suspicious/noArrayIndexKey: a split's children have no identity beyond their position
        <Fragment key={`${path}-${index}`}>
          {index > 0 && (
            <PanelResizeHandle data-pane-ade-slot="split-handle" onDragging={setLayoutResizing} />
          )}
          <Panel
            id={`${path}-${index}`}
            order={index}
            defaultSize={100 / node.children.length}
            minSize={8}
            data-pane-ade-slot="split-panel"
            style={SPLIT_STYLE}
          >
            <LayoutView node={child} path={`${path}-${index}`} drag={drag} inSplit />
          </Panel>
        </Fragment>
      ))}
    </PanelGroup>
  );
}

interface StackViewProps {
  tabs: readonly Tab[];
  active: string;
  header: StackHeader | undefined;
  drag: "all" | "tabs" | "none";
  path: string;
  inSplit: boolean;
}

type ClientHandle = ReturnType<typeof useClient>;

// The panes a tab closes: its own pane, or the panes a layout tab holds, minus those whose type cannot be closed.
function closablePanesOf(
  tab: Tab,
  state: ReturnType<typeof clientState>,
  client: ClientHandle,
): string[] {
  return closablePanes("layout" in tab ? panesOf(tab.layout) : [tab.pane], state, client);
}

// @unit client.tab-close Close a tab from the strip, by middle-click or the strip's close button, closing every closable pane it holds
function closeTab(tab: Tab, client: ClientHandle): void {
  // @call ui.close-panes Close them together and show the pane focus returns to
  closePanes(closablePanesOf(tab, clientState(), client));
}

// @unit client.stack-view Render a stack leaf (headless)
// Shows the stack's tab strip above the active tab's content when the stack holds several tabs,
// or when `layout.stack.showSingleTab` is on (a command can flip it until reload) and the stack is
// a group beside others: one tab inside a split, or the tab group of a split layout. A lone pane
// with nothing beside it has no strip. The content of a pane tab is the pane; the content of a layout
// tab is the nested layout, rendered by this same view. A stack whose active pane is headerless
// (the bar) never has a strip. The strip's close button closes the whole group.
// `data-header` is the stack's header position: its own override, else the
// `layout.stack.header` default.
function StackView({ tabs, active, header, drag, path, inSplit }: StackViewProps) {
  const keys = tabs.map(tabKey);
  const activeTab = tabs.find((tab) => tabKey(tab) === active);
  const client = useClient();
  const configured = useClientState((s) => readStackHeaderDefault(s.config?.sections));
  const position = header ?? configured;
  const showSingleTab = useClientState(
    (s) => s.showSingleTabOverride ?? readShowSingleTab(s.config?.sections),
  );
  const keepMounted = useClientState((s) => readKeepMounted(s.config?.sections));
  const keepMinutes = useClientState((s) => readKeepMountedMinutes(s.config?.sections));
  const kept = useKeptPanes((s) => s.shown);
  const maximizedId = useClientState((s) => s.maximizedId);
  const activeType = useClientState(
    (s) =>
      (s.panes.find((p) => p.id === active) ?? s.surfacePanes.find((p) => p.id === active))?.type,
  );
  const headerless =
    activeType !== undefined && client.panes[activeType]?.traits?.headerless === true;
  const splitGroup =
    activeTab !== undefined && "layout" in activeTab && activeTab.layout.type === "split";
  const showTabs = !headerless && (tabs.length > 1 || (showSingleTab && (inSplit || splitGroup)));
  const orientation = position === "left" || position === "right" ? "vertical" : "horizontal";
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  // The pane this stack shows, or none while a nested layout tab is shown.
  const shownPane = activeTab && "layout" in activeTab ? undefined : active;
  // The group's maximize state: the maximize covers this tab group while it names any of its tabs,
  // so a tab switch keeps the lifted view while the store follows the new active tab.
  const activeKey = activeTab ? tabKey(activeTab) : undefined;
  const tabMaximized = maximizedId !== null && keys.includes(maximizedId);
  // The store maximizes a pane or layout tab from the workspace or the dock, never one in a float.
  const maximizable = useClientState(
    (s) =>
      activeKey !== undefined &&
      ([...s.panes, ...s.surfacePanes].some(
        (p) => p.id === activeKey && paneSurfaceKind(s.surfaces, p) !== "float",
      ) ||
        findLayoutTab(maximizableRoots(s, s.activeWorkspaceId), activeKey) !== undefined),
  );
  // A shown strip stays with the maximized tab, so its restore button is never covered; a lone
  // pane without a strip lifts its own host.
  const stackMaximized =
    tabMaximized && activeTab !== undefined && (showTabs || "layout" in activeTab);
  // The strip's close button closes the whole group, so it shows only while the group has a closable pane.
  const groupClosable = useClientState((s) =>
    tabs.some((tab) => closablePanesOf(tab, s, client).length > 0),
  );
  const closeFromStrip = (tab: Tab): void => {
    // @call client.tab-close Close the tab the user picked on the strip
    closeTab(tab, client);
  };

  // @unit client.stack-kept-panes Keep the panes a stack shows mounted but hidden, so switching back to one is instant
  // Each stack shows its pane, and the panes shown recently (see `client.kept-panes`) stay mounted
  // hidden by React's Activity, so their state and their transcripts survive a switch.
  useEffect(() => {
    if (shownPane === undefined) return;
    const timeoutMs = keepMinutes * 60_000;
    // @call client.kept-panes-expiry Drop the kept panes shown longer ago than the timeout
    startKeptPanesExpiry();
    const state = clientState();
    const live = new Set([...state.panes, ...state.surfacePanes].map((pane) => pane.id));
    // @call client.kept-panes Choose which panes stay mounted
    useKeptPanes.getState().show(shownPane, live, Date.now(), keepMounted, timeoutMs);
    // The stack stopped showing the pane: it is kept only while the cap and the timeout allow.
    return () => useKeptPanes.getState().hide(shownPane, keepMounted, timeoutMs, Date.now());
  }, [shownPane, keepMounted, keepMinutes]);
  const keptHere = tabs.flatMap((tab) =>
    "pane" in tab && (tab.pane === shownPane || Object.hasOwn(kept, tab.pane)) ? [tab.pane] : [],
  );
  const mounted =
    shownPane !== undefined && !keptHere.includes(shownPane) ? [shownPane, ...keptHere] : keptHere;

  // A layout tab is activated through the first pane it holds, which also focuses that pane.
  const activate = (tab: Tab): void => {
    const paneId = paneOfTab(tab);
    if (paneId === undefined) return;
    if (tabKey(tab) !== active) trpcSend("pane.activate", { paneId });
    clientState().focus(paneId);
  };

  const registerTab = (paneId: string, node: HTMLButtonElement | null): void => {
    if (node) tabRefs.current.set(paneId, node);
    else tabRefs.current.delete(paneId);
  };

  // @unit client.tab-key-down Move focus and the active pane along a tab strip with the arrow keys
  // Roving focus over the strip: arrows wrap, Home and End jump, and moving
  // focus also makes that tab the active pane.
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const index = keys.findIndex((key) => tabRefs.current.get(key) === event.target);
    if (index < 0) return;
    // @call client.tab-index-for-key Map the key to a tab index
    const next = tabIndexForKey(event.key, index, keys.length, orientation);
    if (next === null) return;
    const tab = tabs[next];
    if (tab === undefined) return;
    event.preventDefault();
    tabRefs.current.get(tabKey(tab))?.focus();
    activate(tab);
  };

  return (
    <div
      data-pane-ade-slot="stack"
      data-header={position}
      data-maximized={stackMaximized || undefined}
    >
      {showTabs && (
        // The tabs scroll in their own list; the maximize and close buttons stay outside it, at the end.
        <div data-pane-ade-slot="stack-tabs">
          <div role="tablist" aria-orientation={orientation} onKeyDown={onTabKeyDown}>
            {tabs.map((tab) => (
              <TabLabel
                key={tabKey(tab)}
                tab={tab}
                active={tabKey(tab) === active}
                tiled={drag !== "none"}
                onActivate={() => activate(tab)}
                onClose={() => closeFromStrip(tab)}
                registerTab={registerTab}
              />
            ))}
          </div>
          {activeKey !== undefined && maximizable && (
            <StackMaximize
              // Restore toggles the key the group is maximized under, which may lag the active tab.
              targetId={tabMaximized && maximizedId !== null ? maximizedId : activeKey}
              maximized={tabMaximized}
              vertical={orientation === "vertical"}
            />
          )}
          {groupClosable && (
            <StackClose
              // @call client.close-group Close every tab of the group
              onClose={() => closeGroup(tabs, client)}
              vertical={orientation === "vertical"}
            />
          )}
        </div>
      )}
      {activeTab && "layout" in activeTab ? (
        <div
          data-pane-ade-slot="stack-nested"
          data-tab={activeTab.id}
          role="tabpanel"
          aria-labelledby={showTabs ? paneTabId(activeTab.id) : undefined}
        >
          <LayoutView node={activeTab.layout} path={`${path}-${activeTab.id}`} drag={drag} />
        </div>
      ) : null}
      {mounted.map((paneId) => (
        // The shown pane is visible; the kept ones are hidden and keep their state.
        <Activity key={paneId} mode={paneId === shownPane ? "visible" : "hidden"}>
          <ErrorBoundary label={paneId}>
            <PaneHost
              paneId={paneId}
              tiled={drag !== "none"}
              tabId={showTabs ? paneTabId(paneId) : undefined}
            />
          </ErrorBoundary>
        </Activity>
      ))}
    </div>
  );
}
