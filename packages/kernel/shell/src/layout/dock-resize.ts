import { clampDockSize, DOCK_MAX_SIZE, DOCK_MIN_SIZE, type DockSide } from "@pane-ade/ui/host";

const DOCK_RESIZE_STEP = 16;

const GROW_KEY: Record<DockSide, string> = {
  top: "ArrowDown",
  bottom: "ArrowUp",
  left: "ArrowRight",
  right: "ArrowLeft",
};

const SHRINK_KEY: Record<DockSide, string> = {
  top: "ArrowUp",
  bottom: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};

// @unit client.dock-size-for-key Map a resize key to the next dock size
export function dockSizeForKey(key: string, side: DockSide, size: number): number | null {
  if (key === "Home") return DOCK_MIN_SIZE;
  if (key === "End") return DOCK_MAX_SIZE;
  if (key === GROW_KEY[side]) return clampDockSize(size + DOCK_RESIZE_STEP);
  if (key === SHRINK_KEY[side]) return clampDockSize(size - DOCK_RESIZE_STEP);
  return null;
}
