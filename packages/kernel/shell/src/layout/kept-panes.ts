import { clientState } from "@pane-ade/ui";
import { readKeepMounted, readKeepMountedMinutes } from "@pane-ade/ui/host";
import { create } from "zustand";

const EXPIRY_CHECK_MS = 60_000;

/** Each pane that stays mounted, with the time it was last shown. */
type KeptPanes = Readonly<Record<string, number>>;

// @unit client.kept-panes Choose the panes that stay mounted: every shown pane, and up to `limit` others shown most recently, each within the timeout
// A pane some stack shows is always kept. The others are the most recently shown, so a switch
// back is instant; one shown longer ago than the timeout is dropped (0 never drops one by time).
function keptPanes(
  shown: KeptPanes,
  visible: ReadonlySet<string>,
  limit: number,
  timeoutMs: number,
  now: number,
): KeptPanes {
  const others = Object.entries(shown)
    .filter(([id, at]) => !visible.has(id) && (timeoutMs === 0 || now - at <= timeoutMs))
    .sort(([, a], [, b]) => b - a)
    .slice(0, limit);
  const kept: Record<string, number> = Object.fromEntries(others);
  for (const id of visible) if (shown[id] !== undefined) kept[id] = shown[id];
  return kept;
}

function sameKeys(a: KeptPanes, b: KeptPanes): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((id) => Object.hasOwn(b, id));
}

interface KeptPanesState {
  shown: KeptPanes;
  /** The panes some stack currently shows, one per stack. */
  visible: ReadonlySet<string>;
  /** Record a pane as shown now by a stack; a pane no longer in `live` is dropped rather than kept. */
  show(
    paneId: string,
    live: ReadonlySet<string>,
    now: number,
    limit: number,
    timeoutMs: number,
  ): void;
  /** A stack stopped showing a pane: the pane may now be unmounted, once the cap or the timeout says so. */
  hide(paneId: string, limit: number, timeoutMs: number, now: number): void;
  /** Drop the kept panes shown longer ago than the timeout. */
  expire(now: number, limit: number, timeoutMs: number): void;
}

export const useKeptPanes = create<KeptPanesState>((set, get) => {
  const settle = (
    shown: KeptPanes,
    visible: ReadonlySet<string>,
    limit: number,
    timeoutMs: number,
    now: number,
  ): Partial<KeptPanesState> => {
    const next = keptPanes(shown, visible, limit, timeoutMs, now);
    return { visible, shown: sameKeys(next, get().shown) ? get().shown : next };
  };
  return {
    shown: {},
    visible: new Set(),
    show: (paneId, live, now, limit, timeoutMs) => {
      const alive = Object.fromEntries(Object.entries(get().shown).filter(([id]) => live.has(id)));
      set(
        settle(
          { ...alive, [paneId]: now },
          new Set([...get().visible, paneId]),
          limit,
          timeoutMs,
          now,
        ),
      );
    },
    hide: (paneId, limit, timeoutMs, now) => {
      const visible = new Set(get().visible);
      visible.delete(paneId);
      set(settle(get().shown, visible, limit, timeoutMs, now));
    },
    expire: (now, limit, timeoutMs) =>
      set((state) => settle(state.shown, state.visible, limit, timeoutMs, now)),
  };
});

let expiry: ReturnType<typeof setInterval> | undefined;

// @unit client.kept-panes-expiry Drop the kept panes shown longer ago than the timeout, checked once a minute
export function startKeptPanesExpiry(): void {
  if (expiry !== undefined) return;
  expiry = setInterval(() => {
    const sections = clientState().config?.sections;
    useKeptPanes
      .getState()
      .expire(Date.now(), readKeepMounted(sections), readKeepMountedMinutes(sections) * 60_000);
  }, EXPIRY_CHECK_MS);
}
