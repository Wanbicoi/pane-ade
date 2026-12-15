import { reportError } from "@pane-ade/ui";
import { type SiblingSlot, sizesWithSibling } from "./arrange-model.ts";

const SIZES_KEY_PREFIX = "react-resizable-panels:pane-ade-";

// The share a panel has: the library writes it inline, so a theme's computed style is only the fallback
function growOf(element: HTMLElement): number {
  return Number.parseFloat(element.style.flexGrow || getComputedStyle(element).flexGrow);
}

// The shares of a split's panels as laid out now, in order, or null when the split is not mounted
function panelShares(path: string, root: ParentNode): number[] | null {
  const own = new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`);
  const found: Array<{ index: number; grow: number }> = [];
  for (const element of root.querySelectorAll<HTMLElement>("[data-panel-id]")) {
    const match = own.exec(element.dataset.panelId ?? "");
    const index = Number(match?.[1]);
    const grow = growOf(element);
    if (match && Number.isFinite(grow)) found.push({ index, grow });
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.index - b.index);
  const total = found.reduce((sum, entry) => sum + entry.grow, 0);
  return total > 0 ? found.map((entry) => (entry.grow / total) * 100) : null;
}

/** The share of a panel as the layout shows it, or 1 when it is not mounted; a guide draws groups by it. */
export function panelGrow(path: string, root?: ParentNode): number {
  const scope = root ?? (typeof document === "undefined" ? undefined : document);
  const element = scope?.querySelector<HTMLElement>(`[data-panel-id="${path}"]`);
  const grow = element ? growOf(element) : Number.NaN;
  return Number.isFinite(grow) && grow > 0 ? grow : 1;
}

// @unit client.arrange-save-sibling-sizes Save the shares a split will have once a new group joins it
// The new group takes half of its neighbour's share. The split library keeps a split's shares
// under its panel ids, which the new child changes, so they are written for the ids the split will have.
export function saveSiblingSizes(
  slot: SiblingSlot,
  storage: Storage = localStorage,
  root: ParentNode = document,
): void {
  const current = panelShares(slot.path, root);
  if (!current) return;
  const layout = sizesWithSibling(current, slot.neighbour, slot.index);
  const ids = layout.map((_, index) => `${slot.path}-${index}`);
  const panelKey = [...ids].sort((a, b) => a.localeCompare(b)).join(",");
  const key = `${SIZES_KEY_PREFIX}${slot.path}`;
  try {
    const saved = JSON.parse(storage.getItem(key) ?? "{}");
    const state = typeof saved === "object" && saved !== null ? saved : {};
    storage.setItem(key, JSON.stringify({ ...state, [panelKey]: { expandToSizes: {}, layout } }));
  } catch (error) {
    // A full or blocked storage leaves the new group an equal share, which is only a default.
    reportError(error, { severity: "warning", source: "arrange.sizes" });
  }
}
