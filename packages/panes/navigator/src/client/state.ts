import { clientState, newId, reportError, workbench } from "@pane-ade/ui";
import { create } from "zustand";
import { MAX_STOPS_LIMIT, navigatorConfigSchema, type Place } from "../shared/index.ts";
import { loadHistory } from "./api.ts";
import { openHere } from "./open-pane.ts";
import { createHistorySaver } from "./persist.ts";
import { restorePlace } from "./restore.ts";
import {
  backTarget,
  emptyTrail,
  foldPlace,
  forwardTarget,
  goTo,
  openStopBehind,
  record,
  replacePlace,
  type Trail,
  type TrailChange,
  trailOf,
  trim,
} from "./trail.ts";

export function reportNavigatorError(error: unknown): void {
  reportError(error, { source: "navigator" });
}

/** After a restore, the pane settling onto the place updates the stop it was restored to. */
const SETTLE_MS = 1500;

// @unit navigator.max-stops Read the configured limit on the tree
// Null until the config push arrives, so a cold start trims nothing and never applies the
// default over a limit the user raised. Recording falls back to the ceiling meanwhile.
function configuredMaxStops(): number | null {
  const raw = clientState().config?.sections.navigator;
  if (raw === undefined) return null;
  const parsed = navigatorConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data.maxStops : null;
}

interface NavigatorState {
  trail: Trail;
  unavailable: Record<string, true>;
  /** Until this time, a place the restored pane reports updates its stop instead of adding one. */
  settlingUntil: number;
  hydrate(): Promise<void>;
  /** Add the place the user is at; `null` is a place that does not count and changes nothing. */
  observe(place: Place | null, now: number): void;
  goTo(id: string): Promise<void>;
  back(): Promise<void>;
  forward(): Promise<void>;
  /** Focus the nearest open pane behind the closed one, in this workspace or the dock; `false` when none is open here. */
  focusedPaneClosed(): boolean;
  /** The pane to show in place of `closing`, or `undefined` when no earlier stop is open here. */
  closeSuccessor(closing: readonly string[]): string | undefined;
}

// @unit navigator.state Own the history tree and move through it
// The tree is client state that is stored as it changes. Going to a stop makes it the
// current one at once, then restores its place; a place the restored pane reports while it
// settles updates that stop, while any other pane's place is recorded at once.
export const useNavigator = create<NavigatorState>((set, get) => {
  const saver = createHistorySaver();

  const apply = (change: TrailChange): void => {
    if (change.trail === get().trail) return;
    set({ trail: change.trail });
    saver.queue(change, change.trail.current);
  };

  const showStop = async (id: string): Promise<void> => {
    const change = goTo(get().trail, id);
    const stop = change?.trail.stops[id];
    if (!change || !stop) return;
    set({ settlingUntil: Date.now() + SETTLE_MS });
    apply(change);
    set((state) => {
      const { [id]: _, ...rest } = state.unavailable;
      return { unavailable: rest };
    });
    // @call navigator.restore-place Put the user back at the place
    const shown = await restorePlace(stop.place);
    if (shown === null) {
      set((state) => ({ unavailable: { ...state.unavailable, [id]: true } }));
      reportError(`could not reopen ${stop.place.label}`, {
        severity: "warning",
        source: "navigator",
      });
      return;
    }
    if (shown.paneId !== stop.place.paneId) {
      // @call navigator.trail-replace-place Keep the pane the place was reopened in
      apply(replacePlace(get().trail, id, shown));
    }
  };

  return {
    trail: emptyTrail(),
    unavailable: {},
    settlingUntil: 0,

    // @unit navigator.hydrate Read the stored history when the client starts
    async hydrate() {
      try {
        // @call navigator.load-history Read the stored history
        const stored = await loadHistory();
        const trail = trailOf(stored.stops, stored.current);
        // @call navigator.max-stops Read the configured limit
        const limit = configuredMaxStops();
        // NOTE: The config may not have reached the client yet; the next record trims then.
        if (limit === null) {
          set({ trail });
          return;
        }
        // @call navigator.trail-trim Cut the stored trail to its limit
        const trimmed = trim(trail, limit);
        set({ trail: trimmed.trail });
        if (trimmed.remove.length > 0) saver.queue(trimmed, trimmed.trail.current);
      } catch (error) {
        reportError(error, { severity: "warning", source: "navigator.load" });
      }
    },

    // @unit navigator.observe Record the place the user is at
    observe(place, now) {
      if (place === null) return;
      const { trail } = get();
      if (now < get().settlingUntil) {
        const current = trail.current === null ? undefined : trail.stops[trail.current];
        if (current && current.place.paneId === place.paneId) {
          // @call navigator.trail-replace-place Update the stop the restore went to
          apply(replacePlace(trail, current.id, place));
          return;
        }
        // NOTE: A change in another pane is a new place even while this one settles.
      }
      const here = trail.current === null ? undefined : trail.stops[trail.current];
      // @call navigator.trail-fold Fold the small move into the current stop
      const folded = here && foldPlace(trail, here, place);
      if (folded) {
        apply(folded);
        return;
      }
      // @call navigator.max-stops Read the configured limit
      // @call navigator.trail-record Add the place to the history
      apply(
        record(trail, place, {
          now,
          newId: () => newId("stop"),
          // NOTE: Before the config arrives, keep everything the ceiling allows.
          maxStops: configuredMaxStops() ?? MAX_STOPS_LIMIT,
        }),
      );
    },

    // @unit navigator.go-to Go to a stop and show its place
    goTo: showStop,

    // @unit navigator.back Go back to the stop this one came from
    async back() {
      // @call navigator.trail-back-target Find the stop this came from
      const target = backTarget(get().trail);
      // @call navigator.go-to Go to the stop
      if (target !== null) await showStop(target);
    },

    // @unit navigator.forward Go forward along the branch last walked
    async forward() {
      // @call navigator.trail-forward-target Pick the child Forward follows
      const target = forwardTarget(get().trail);
      // @call navigator.go-to Go to the stop
      if (target !== null) await showStop(target);
    },

    // @unit navigator.focused-pane-closed Go back to the previous open pane when the focused one closes
    // The nearest stop, from the current one up, whose pane is still open in the active workspace
    // or the dock gets focus. A pane in another workspace is skipped, so the close never switches
    // workspace. The move is recorded like any other, so Back from there reopens the closed pane.
    // With no such stop, focus stays where the close left it.
    focusedPaneClosed() {
      // @call navigator.close-successor Find where to go
      const paneId = get().closeSuccessor([]);
      if (paneId === undefined) return false;
      // @call ui.focus-pane Focus the pane, switching workspace if needed
      workbench.focusPane(paneId);
      return true;
    },

    // @unit navigator.close-successor Name the pane to show in place of panes about to close
    // The nearest stop, from the current one up, whose pane is open in the active workspace or
    // the dock and is not closing. The kernel asks it before a close of the focused pane, so the
    // server shows that pane at once; `focusedPaneClosed` asks it after a close nobody named.
    closeSuccessor(closing) {
      const state = clientState();
      // @call navigator.trail-open-stop-behind Find the nearest earlier stop whose pane is still open here
      const target = openStopBehind(
        get().trail,
        (paneId) => !closing.includes(paneId) && openHere(state, paneId) !== undefined,
      );
      return target === null ? undefined : get().trail.stops[target]?.place.paneId;
    },
  };
});
