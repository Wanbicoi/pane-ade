import { type ClientState, fileWorkspaceId, type Pane, paneTitle } from "@pane-ade/ui";
import { type Place, placeSchema } from "../shared/index.ts";

/** NOTE: The pane type this package owns; its own view is never a place to come back to. */
const OWN_TYPE = "navigator";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstText(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value !== "");
}

function shortName(target: string): string {
  try {
    const url = new URL(target);
    if (url.protocol === "http:" || url.protocol === "https:") return url.host;
  } catch {}
  return target.split("/").filter(Boolean).pop() ?? target;
}

// @unit navigator.place-label Name a place for its node
// By convention a pane's config says what it shows (`path`, `url`, `focus`, `range`) and its
// view says where in it (`line`, `focus`). The navigator reads those names and nothing else:
// a pane that uses others is still tracked, with its title for a label.
/** @public Exercised by the tests. */
export function labelOf(title: string, config: unknown, view: unknown): string {
  const settings = isRecord(config) ? config : {};
  const position = isRecord(view) ? view : {};
  const target = firstText(settings.path, settings.url, settings.focus, settings.range);
  const name = target === undefined ? title : shortName(target);
  if (typeof position.line === "number") return `${name}:${position.line}`;
  const focus = firstText(position.focus);
  return focus !== undefined && focus !== target ? `${name} · ${shortName(focus)}` : name;
}

const CHROME_TYPES = new Set([OWN_TYPE, "bar"]);

export type Signatures = ReadonlyMap<string, { config: string; view: string }>;

function eligiblePanes(state: ClientState): Pane[] {
  const seen = new Set<string>();
  return [...state.panes, ...state.surfacePanes].filter((pane) => {
    if (seen.has(pane.id)) return false;
    seen.add(pane.id);
    return state.surfaces[pane.surfaceId]?.kind !== "float" && !CHROME_TYPES.has(pane.type);
  });
}

function placeOf(state: ClientState, pane: Pane): Place | null {
  const view = state.views[pane.id]?.view ?? null;
  const parsed = placeSchema.safeParse({
    paneType: pane.type,
    paneId: pane.id,
    workspaceId: fileWorkspaceId(state, pane),
    config: pane.config ?? {},
    view,
    label: labelOf(paneTitle(pane), pane.config, view),
  });
  return parsed.success ? parsed.data : null;
}

function preferred(panes: readonly Pane[], focusedPaneId: string | null): Pane | undefined {
  return panes.find((pane) => pane.id === focusedPaneId) ?? panes.at(-1);
}

// TODO: markdown (scroll anchor) and git diff (visible hunk) report no view state, so a stop in
// them restores the file but not the place within it. Have each call `setPaneView` and mark its
// target with `useRestoreFlash`, as the editor and explorer do. The web pane's page inside its
// iframe cannot be seen at all, so only its URL is a place.
// @unit navigator.next-place Read where the user is now: the pane whose place changed or the one focused
// Opening a file from the explorer changes the editor, not the pane that has focus, and the
// editor is the place to come back to. So the pane whose config changed wins (a file opened,
// a range chosen), then the one whose view changed (a cursor moved, a row focused). With
// neither changed, a new focused pane is the place, so Back and Forward walk every pane the
// user visited, tabs and workspaces included. The first read seeds the focused pane. A
// floating palette, the bar and the navigator itself never count. Returns what to compare
// against next time.
export function nextPlace(
  state: ClientState,
  previous: Signatures | null,
  previousFocus: string | null,
): { place: Place | null; signatures: Signatures } {
  const panes = eligiblePanes(state);
  const signatures: Signatures = new Map(
    panes.map((pane) => [
      pane.id,
      {
        config: JSON.stringify(pane.config ?? {}),
        view: JSON.stringify(state.views[pane.id]?.view ?? null),
      },
    ]),
  );
  const focused = panes.find((pane) => pane.id === state.focusedPaneId);
  if (previous === null) return { place: focused ? placeOf(state, focused) : null, signatures };

  const configChanged = panes.filter(
    (pane) => previous.get(pane.id)?.config !== signatures.get(pane.id)?.config,
  );
  const viewChanged = panes.filter(
    (pane) => previous.get(pane.id)?.view !== signatures.get(pane.id)?.view,
  );
  const focusChanged = state.focusedPaneId !== previousFocus;
  const pane =
    preferred(configChanged, state.focusedPaneId) ??
    preferred(viewChanged, state.focusedPaneId) ??
    (focusChanged ? focused : undefined);
  return { place: pane ? placeOf(state, pane) : null, signatures };
}
