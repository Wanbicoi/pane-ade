import { type Pane, tabKey } from "@pane-ade/core";
import { useClient, useClientState, usePaneTitle } from "@pane-ade/ui";
import { layoutTabDefaultTitle, paneOfTab, type Tab } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { dragSourcePanes, layoutRoots, usePaneDrag } from "./pane-drag.ts";
import { panePanelId, paneTabId } from "./tab-nav.ts";

interface TabLabelProps {
  tab: Tab;
  active: boolean;
  tiled: boolean;
  onActivate: () => void;
  onClose: () => void;
  registerTab?: (key: string, node: HTMLButtonElement | null) => void;
  /** The arrange guide draws a second copy of the strip, so its tabs carry no id or controls of their own. */
  guide?: boolean;
}

// @unit client.tab-label Render the strip button of a tab, a pane or a nested layout, named by its own name or else by its pane or panes; it drags, activates, and closes on middle-click
// A pane tab drags its pane and a layout tab drags the whole tab with every pane it holds.
export function TabLabel({
  tab,
  active,
  tiled,
  onActivate,
  onClose,
  registerTab,
  guide = false,
}: TabLabelProps): ReactElement {
  const client = useClient();
  const key = tabKey(tab);
  const lead = paneOfTab(tab);
  const layoutTab = "layout" in tab ? tab : undefined;
  const layoutTabId = layoutTab?.id;
  const startDrag = usePaneDrag(lead ?? "", { enabled: tiled && lead !== undefined, layoutTabId });
  const dragging = useClientState((s) => {
    if (s.paneDrag === null) return false;
    if (layoutTabId !== undefined) return s.paneDrag.sourceTabId === layoutTabId;
    return lead !== undefined && dragSourcePanes(s.paneDrag, layoutRoots(s)).includes(lead);
  });
  const pane = useClientState((s) =>
    lead === undefined
      ? undefined
      : (s.panes.find((p) => p.id === lead) ?? s.surfacePanes.find((p) => p.id === lead)),
  );
  const derived = useClientState((s) =>
    layoutTab === undefined
      ? ""
      : layoutTabDefaultTitle(layoutTab, (id) => {
          const found = s.panes.find((p) => p.id === id) ?? s.surfacePanes.find((p) => p.id === id);
          return found ? client.paneTitle(found) : id;
        }),
  );
  // A pane tab without a name of its own shows its pane's live title; a layout tab, the names of its panes.
  const label =
    layoutTab !== undefined
      ? (layoutTab.title ?? derived)
      : (tab.title ?? (pane ? <PaneTabTitle pane={pane} /> : lead));
  return (
    <button
      type="button"
      role="tab"
      id={guide ? undefined : paneTabId(key)}
      aria-selected={active}
      aria-controls={!guide && active && "pane" in tab ? panePanelId(tab.pane) : undefined}
      tabIndex={active ? 0 : -1}
      data-pane-ade-slot="stack-tab"
      data-kind={layoutTab !== undefined ? "layout" : undefined}
      data-tab-key={key}
      data-tab-open={tiled ? lead : undefined}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        // NOTE: A middle press closes on release; it must not start a drag or autoscroll.
        if (event.button === 1) event.preventDefault();
        else startDrag(event);
      }}
      onClick={onActivate}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        // @call client.tab-close Close the tab on middle-click
        onClose();
      }}
      ref={registerTab && ((node) => registerTab(key, node))}
    >
      {label}
    </button>
  );
}

interface PaneTabTitleProps {
  pane: Pane;
}

// @unit client.pane-tab-title Name a pane tab by the pane's live title, the same one its header shows, unless the tab has a name of its own
function PaneTabTitle({ pane }: PaneTabTitleProps): string {
  // @call ui.use-pane-title Read the pane's live title
  return usePaneTitle(pane);
}
