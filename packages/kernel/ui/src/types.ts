export type {
  DockSide,
  DockSurface,
  FloatSurface,
  KeymapConfig,
  LayoutNode,
  Pane,
  PaneDropZone,
  StackHeader,
  Surface,
  Workspace,
} from "@pane-ade/core";

import type { DockSide, PaneDropZone } from "@pane-ade/core";

export interface PaneDrag {
  /** The dragged pane's id; for a layout tab, the id of its first pane. */
  sourceId: string;
  /** The layout tab being dragged as a whole; undefined for a single pane. */
  sourceTabId?: string;
  /** True when the whole tab group moves, every tab of the stack holding the source. */
  wholeStack?: boolean;
  /**
   * The arrange zone the pointer is over. `tabId` is the layout tab it names, when that tab is not
   * a pane's own: `paneId` is then its first pane. `surfaceEdge` lands around the whole tree.
   */
  target: { paneId: string; zone: PaneDropZone; tabId?: string; surfaceEdge?: boolean } | null;
  side?: DockSide | null;
  /** The workspace whose empty layout the pointer is over. */
  workspaceId?: string | null;
  /** The box, in viewport pixels, that previews what dropping on the target makes. */
  ghost?: { left: number; top: number; width: number; height: number };
  /** Where the drop adds a child to a split of the same direction, so its shares can be saved first. */
  sibling?: { path: string; index: number; neighbour: number };
}

/**
 * Arrange mode: `drag` while a pane or group is dragged (it ends with the drop or Escape), and
 * `explicit` once the user asked for it (it stays on; a click on a zone opens a pane there).
 */
export type ArrangeMode = "off" | "drag" | "explicit";
export type { DoctorReport, LayoutError, RuntimeConfig } from "@pane-ade/protocol";
