/**
 * Whether a card shows under the ticked workspaces. Nothing ticked shows every card; with some
 * ticked, a card shows only when its agent's pane was in one of them (an item has no workspace).
 */
export function showsCard(
  card: { readonly workspaceId: string | null },
  chosen: ReadonlySet<string>,
): boolean {
  if (chosen.size === 0) return true;
  return card.workspaceId !== null && chosen.has(card.workspaceId);
}
