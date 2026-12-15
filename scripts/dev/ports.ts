// @unit dev.ports Derive stable per-checkout dev ports
// The main checkout keeps 4780/5173. A worktree gets a slot in
// 1..99 hashed from its absolute path, so two checkouts never claim the
// same port pair unless they collide. Probing at startup moves to the next
// slot when something else already owns a pair.

const API_BASE_PORT = 4780;
const UI_BASE_PORT = 5173;
const WORKTREE_SLOT_COUNT = 99;

export interface DevPorts {
  api: number;
  ui: number;
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// @unit dev.slot-for-root Pick the starting slot for a checkout
function slotForRoot(root: string, worktree: boolean): number {
  if (!worktree) return 0;
  return 1 + (fnv1a(root) % WORKTREE_SLOT_COUNT);
}

// @unit dev.ports-for-slot Map a slot to its API and UI ports
export function portsForSlot(slot: number): DevPorts {
  return { api: API_BASE_PORT + slot, ui: UI_BASE_PORT + slot };
}

// @unit dev.slots-for-root Order slots to probe, starting at the checkout's own slot
// Worktrees never probe slot 0, so they cannot steal the main
// checkout's default ports.
export function slotsForRoot(root: string, worktree: boolean): number[] {
  const start = slotForRoot(root, worktree);
  const pool = worktree
    ? Array.from({ length: WORKTREE_SLOT_COUNT }, (_, index) => index + 1)
    : [0, ...Array.from({ length: WORKTREE_SLOT_COUNT }, (_, index) => index + 1)];
  const index = Math.max(0, pool.indexOf(start));
  return [...pool.slice(index), ...pool.slice(0, index)];
}
