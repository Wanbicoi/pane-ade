import type { Card } from "../shared/index.ts";

/**
 * The one card per pane that stands for it, as the agents pane picks its lead row: the pane's
 * own record (no id), else its first card in board order. Focus highlights only that card;
 * the rest are sub-rows. Ended cards stand for nothing, and items stand for no pane.
 */
export function leadCardIds(cards: readonly Card[]): Set<string> {
  const live = cards.filter((card) => !card.ended && card.paneId !== null);
  const leads = new Map<string, string>();
  for (const card of live) {
    if (card.paneId !== null && card.recordId === null && !leads.has(card.paneId)) {
      leads.set(card.paneId, card.id);
    }
  }
  for (const card of live) {
    if (card.paneId !== null && !leads.has(card.paneId)) leads.set(card.paneId, card.id);
  }
  return new Set(leads.values());
}
