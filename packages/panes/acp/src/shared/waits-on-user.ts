import type { AcpEntry } from "./contract/index.ts";

// @unit acp.waits-on-user Say whether the chat waits on the user: a question or permission prompt left open
// Such a prompt can outlive its turn, so it is told from the entries, not from the busy state.
export function waitsOnUser(entries: readonly AcpEntry[]): boolean {
  return entries.some(
    (entry) =>
      (entry.kind === "question" || entry.kind === "permission") && entry.outcome === undefined,
  );
}
