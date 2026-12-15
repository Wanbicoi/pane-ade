import { type Pane, tabKey } from "@pane-ade/core";
import { useClient, useClientState } from "@pane-ade/ui";
import { findPane, readStackHeaderDefault } from "@pane-ade/ui/host";
import { Fragment, type ReactElement } from "react";
import type { GuideNode, GuideStack, Ring, Zone } from "./arrange-model.ts";
import { panelGrow } from "./arrange-sizes.ts";
import { zoneAttributes } from "./arrange-zone-dom.ts";
import { GuidePaneHeader } from "./GuidePaneHeader.tsx";
import { GuideStrip } from "./GuideStrip.tsx";

interface Props {
  node: GuideNode;
  /** The share of the split the frame sits in, from the layout it mirrors. */
  grow: number;
  explicit: boolean;
}

interface ZoneViewProps {
  zone: Zone;
  collapsed?: boolean;
}

// One drop target of the guide: it carries its drop in data attributes, and the drag reads them back
function ZoneView({ zone, collapsed = false }: ZoneViewProps): ReactElement {
  return (
    <div
      data-pane-ade-slot="arrange-zone"
      data-collapsed={collapsed || undefined}
      aria-hidden="true"
      {...zoneAttributes(zone)}
    />
  );
}

// The sides whose ring is drawn as padding; a collapsed ring is a thin edge that grows on hover
function openSides(rings: readonly Ring[]): string {
  return rings
    .filter((ring) => !ring.collapsed)
    .map((ring) => ring.side)
    .join(" ");
}

// @unit client.guide-frame Draw one frame of the arrange guide: a split of groups, or a group with its strip, header and body
// A schematic of the layout tree: the panes stay mounted under it and nothing resizes. Each frame owns
// the rings of the sides its parent does not cover, and a split puts a slot between two children.
export function GuideFrame({ node, grow, explicit }: Props): ReactElement {
  if (node.type === "split") {
    return (
      <div
        data-pane-ade-slot="arrange-frame"
        data-arrange-frame=""
        data-type="split"
        data-dir={node.dir}
        data-rings={openSides(node.rings)}
        style={{ flexGrow: grow }}
      >
        {node.rings.map((ring) => (
          <ZoneView key={ring.side} zone={ring.zone} collapsed={ring.collapsed} />
        ))}
        <div data-pane-ade-slot="arrange-split" data-dir={node.dir}>
          {node.children.map((child) => (
            <Fragment key={child.node.path}>
              {child.slot && <ZoneView zone={child.slot} />}
              <GuideFrame node={child.node} grow={panelGrow(child.node.path)} explicit={explicit} />
            </Fragment>
          ))}
        </div>
      </div>
    );
  }
  return <GuideGroup node={node} grow={grow} explicit={explicit} />;
}

interface GroupProps {
  node: GuideStack;
  grow: number;
  explicit: boolean;
}

function GuideGroup({ node, grow, explicit }: GroupProps): ReactElement {
  const configured = useClientState((s) => readStackHeaderDefault(s.config?.sections));
  const position = node.header ?? configured;
  const shown = node.tabs.find((tab) => tabKey(tab) === node.active) ?? node.tabs[0];
  const paneId = shown && "pane" in shown ? shown.pane : undefined;
  const pane = useClientState((s) => (paneId === undefined ? undefined : findPane(s, paneId)));
  return (
    <div
      data-pane-ade-slot="arrange-frame"
      data-arrange-frame=""
      data-type="stack"
      data-rings={openSides(node.rings)}
      style={{ flexGrow: grow }}
    >
      {node.rings.map((ring) => (
        <ZoneView key={ring.side} zone={ring.zone} collapsed={ring.collapsed} />
      ))}
      <div data-pane-ade-slot="arrange-box" data-header={position}>
        <GuideStrip node={node} position={position} explicit={explicit} />
        <div data-pane-ade-slot="arrange-main">
          {pane && <GuidePaneHeader pane={pane} />}
          <div data-pane-ade-slot="arrange-body" data-arrange-body="">
            {node.nested ? (
              <GuideFrame node={node.nested} grow={1} explicit={explicit} />
            ) : (
              <GuideBody pane={pane} tabs={node.tabs.length} />
            )}
            {node.inner.map((ring) => (
              <ZoneView key={ring.side} zone={ring.zone} />
            ))}
            {node.center && <ZoneView zone={node.center} />}
          </div>
        </div>
      </div>
    </div>
  );
}

interface BodyProps {
  pane: Pane | undefined;
  tabs: number;
}

// What stands for a pane's body: its type and the count of tabs of its group
function GuideBody({ pane, tabs }: BodyProps): ReactElement {
  const client = useClient();
  const title = pane ? client.paneTitle(pane) : "";
  return (
    <span>
      {title}
      {tabs > 1 ? ` · ${tabs} tabs` : ""}
    </span>
  );
}
