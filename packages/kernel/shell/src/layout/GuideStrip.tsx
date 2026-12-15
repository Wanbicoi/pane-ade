import { paneOfTab, type StackHeader, tabKey } from "@pane-ade/core";
import { Button, clientState, Icon, trpcSend, useClient, useClientState } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { GuideStack } from "./arrange-model.ts";
import { openPaneAtZone } from "./arrange-open.ts";
import { closeGroup } from "./close-group.ts";
import { GuidePositionMenu } from "./GuidePositionMenu.tsx";
import { usePaneDrag } from "./pane-drag.ts";
import { StackClose } from "./StackClose.tsx";
import { StackMaximize } from "./StackMaximize.tsx";
import { TabLabel } from "./TabLabel.tsx";

interface Props {
  node: GuideStack;
  position: StackHeader;
  /** The arrange mode the guide is in: only an explicit one adds tabs by a click. */
  explicit: boolean;
}

// @unit client.guide-strip Draw a group's tab strip in the arrange guide: its grip, its tabs and the buttons at its end
// Always shown. The grip drags the whole group with every tab; each tab drags itself. The add button opens
// a pane as the group's last tab, the position menu sets the strip's edge, maximize takes the shown tab,
// and close takes every tab of the group.
export function GuideStrip({ node, position, explicit }: Props): ReactElement {
  const client = useClient();
  const vertical = position === "left" || position === "right";
  const first = node.tabs[0];
  const lead = first && paneOfTab(first);
  const startGroupDrag = usePaneDrag(lead ?? "", {
    enabled: lead !== undefined,
    layoutTabId: first && "layout" in first ? first.id : undefined,
    wholeStack: true,
  });
  const shown = node.tabs.find((tab) => tabKey(tab) === node.active) ?? first;
  const shownKey = shown ? tabKey(shown) : undefined;
  const maximized = useClientState((s) => shownKey !== undefined && s.maximizedId === shownKey);
  const last = node.tabs.at(-1);
  const lastLead = last && paneOfTab(last);
  const activate = (key: string, paneId: string | undefined): void => {
    if (paneId === undefined) return;
    if (key !== node.active) void trpcSend("pane.activate", { paneId });
    clientState().focus(paneId);
  };
  // @call client.close-group Close every tab of the group
  const closeWholeGroup = (): void => closeGroup(node.tabs, client);
  return (
    <div
      data-pane-ade-slot="arrange-strip"
      data-arrange-strip=""
      data-orientation={vertical ? "vertical" : "horizontal"}
    >
      <span data-pane-ade-slot="arrange-grip">
        <Button
          variant="ghost"
          size={vertical ? "xs" : "icon"}
          title="Drag the whole tab group"
          aria-label="Drag the whole tab group"
          onPointerDown={startGroupDrag}
        >
          <Icon name="grip-vertical" />
          {vertical && "Move"}
        </Button>
      </span>
      <div role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"}>
        {node.tabs.map((tab) => (
          <TabLabel
            key={tabKey(tab)}
            guide
            tab={tab}
            active={tabKey(tab) === node.active}
            tiled
            onActivate={() => activate(tabKey(tab), paneOfTab(tab))}
            onClose={() => closeGroup([tab], client)}
          />
        ))}
      </div>
      {explicit && lastLead !== undefined && (
        <Button
          variant="ghost"
          size={vertical ? "xs" : "icon"}
          title="Add a tab"
          aria-label="Add a tab"
          onClick={() =>
            openPaneAtZone({
              paneId: lastLead,
              zone: "tab-after",
              ...(last && "layout" in last ? { tabId: last.id } : {}),
            })
          }
        >
          <Icon name="plus" />
          {vertical && "Add tab"}
        </Button>
      )}
      {lead !== undefined && (
        <GuidePositionMenu paneId={lead} current={position} vertical={vertical} />
      )}
      {shownKey !== undefined && (
        <StackMaximize targetId={shownKey} maximized={maximized} vertical={vertical} />
      )}
      <StackClose onClose={closeWholeGroup} vertical={vertical} />
    </div>
  );
}
