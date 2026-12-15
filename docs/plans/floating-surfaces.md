# Floating surfaces

Status: implemented, 2026-12-10. Records decisions, not current behavior; `docs/architecture/layout.md` describes what runs. Builds on `docs/plans/surfaces.md`.

## Intent

A floating window behaves like a small workspace: it holds tabs and splits, can be dragged and resized, and its panes move between a float, the dock and a workspace. Before this, a float was one pane with `floating=1`: no tree, a fixed centered size, and split, add-tab and move refused.

## Decisions

1. **Type.** `Surface` gains a third member: `FloatSurface { id, kind: "float", root, dx, dy, width, height, z }`. Geometry is CSS px. `dx`/`dy` are the window center's offset from the viewport center, so the server needs no viewport size and the CSS stays `translate(calc(-50% + offset))`. `z` orders windows; a raise sets max + 1. A float's id is `f_<random>` (`newFloatSurfaceId`), never a workspace id.
2. **Global and persistent.** Floats show in every workspace, like the dock. They persist in the `surfaces` table (layout migration `0017`: nullable integer columns `dx`, `dy`, `width`, `height`, `z`; `kind = 'float'`).
3. **No `floating` flag.** `Pane.floating` and `panes.floating` are removed. A pane is floating when `paneSurfaceKind(surfaces, pane) === "float"`. `PaneDefinition.defaultFloating` stays: "opens in a new float". `floatSize` is the initial width and height (default 560x360). A new float's `dx`/`dy` cascade by 24px per existing float (`nextFloatGeometry`), decided by the server.
4. **Lifecycle.** `pane.create` with `floating: true`, or a type with `defaultFloating`, creates a new float holding the pane as its only tab. The server deletes a float in the same transaction in which its tree becomes empty (last pane closed or moved out). A pane on a float runs in the caller's or active workspace like a dock pane (`PaneContext`, `contextPane`).
5. **Operations.** Split, addTab, activate, moveTab, setHeader, rename, nest, unnest and move work on a float exactly as on a workspace: `SurfaceService` is generic and every float refusal is lifted. `pane.move` works between any two surfaces. New `pane.moveToFloat { paneId, layoutTabId? }` makes a new float with default geometry; `moveToDock` and `moveToWorkspace` stay. A fit-size pane (the bar) is refused in a float as in a workspace. Floats are not maximizable and have no minimize.
6. **Procedures.** `float.setGeometry { surfaceId, dx, dy, width, height }` clamps with `clampFloatGeometry` (min 240x160, max `FLOAT_MAX_SIZE` 4000, offsets within `FLOAT_MAX_OFFSET` 4000) and pushes the clamped surface. `float.raise { surfaceId }` sets `z = nextFloatZ(floats)`, a no-op for the top float. `pane.create` keeps `floating?: boolean`; with `surfaceId` also set the server refuses.
7. **Wire.** Floats ride `state.surface`, `state.surfaceRemoved` and snapshot `surfaces`; panes ride `state.panes` keyed by `surfaceId`. No new push kind. `layoutError` is unchanged. A float's tree is validated on write; an unreadable stored float is logged as an error and left alone, like a dock side, and `floating.closeAll` is its recovery (open question 1).
8. **Client.** Store `surfaces` already holds floats. New selector `floatSurfaces(state)` in `packages/kernel/ui` (from `floatSurfacesOf`, ordered by z). The mobile view lists float panes in the same global group as dock panes and never renders windows. `floating.closeAll` closes every pane on a float surface. `open.ts` `placement: "float"` creates a new float. A float source pane has a real stack, so `tab` and `split` placements work in it.
9. **CSS.** Slots `floating-layer` (kept) and `floating-window` (kept, one per float surface). The window is a surface root holding the same `split-panel` and stack hooks as a workspace. The drag handle is the tab strip of the window's first stack plus a thin `floating-window-handle` slot on the frame; a resize grip is `floating-window-resize`. `data-floating-pane` becomes `data-float-surface="<id>"`. No `floating-window-bar` slot.

## The contract (D0)

Core (`surface.ts`, exported from `@pane-ade/core` and `@pane-ade/core/surface`):

```ts
interface FloatSurface {
  id: string;
  kind: "float";
  root: LayoutNode | null;
  dx: number;
  dy: number;
  width: number;
  height: number;
  z: number;
}
type Surface = WorkspaceSurface | DockSurface | FloatSurface;
interface FloatGeometry {
  dx: number;
  dy: number;
  width: number;
  height: number;
}
const FLOAT_MIN_WIDTH = 240,
  FLOAT_MIN_HEIGHT = 160,
  FLOAT_MAX_SIZE = 4000,
  FLOAT_MAX_OFFSET = 4000;
const FLOAT_DEFAULT_SIZE = { width: 560, height: 360 };
const FLOAT_CASCADE_STEP = 24,
  FLOAT_CASCADE_SLOTS = 8;
function newFloatSurfaceId(): string; // "f_<12 hex>"
function isFloatSurface(surface: Surface): surface is FloatSurface;
function floatSurfacesOf(surfaces: Iterable<Surface>): FloatSurface[]; // z ascending, then id
function clampFloatGeometry(g: FloatGeometry): FloatGeometry; // whole px; non-finite -> centered / default size
function nextFloatGeometry(
  existing: Iterable<FloatSurface>,
  size?: { w: number; h: number },
): FloatGeometry;
function nextFloatZ(existing: Iterable<FloatSurface>): number; // max z + 1, 1 with none
```

`Pane` has no `floating`; `paneSchema` neither. `surfaceSchema` accepts a float: id starts `f_`, integer geometry within the bounds above, integer `z >= 0`, a root that repeats a tab key is refused. The cascade starts over after 8 floats (`FLOAT_CASCADE_SLOTS`) so no window drifts off screen.

Protocol (`procedures.ts`): `paneMoveToFloatParams { paneId, layoutTabId? }`, `floatSetGeometryParams { surfaceId, dx, dy, width, height }` (unclamped numbers; the server clamps), `floatRaiseParams { surfaceId }`, and their `PaneMoveToFloatParams`, `FloatSetGeometryParams`, `FloatRaiseParams` types. `paneCreateParams.floating` stays, documented.

SDK: `PaneDefinition.floatSize` and `defaultFloating` carry their new meaning in `packages/kernel/core/src/pane.ts` (re-exported by the SDK); no SDK code changed. No contract version bump: no `Pane` shape crosses the kernel contract.

## Lanes

Derived by grep for `floating`, `Floating`, `floatSize`, `defaultFloating`, `float`, `FloatingLayer`, `lastTiledFocusId`, `data-floating`. After D0 the tree is red on `Pane.floating` and `Surface` exhaustiveness until both lanes land; run `bun run fix` before `bun run verify`.

### SERVER lane

`packages/kernel/layout/src`:

- `surface.ts`: lift the refusals at l.496 and l.510 (`cannot split a floating pane`), l.521 and l.537 (`cannot add a tab to a floating pane`), l.554-559 (`floatingRefusal`), l.583 (`floating: false`), l.689 (`cannot move a floating pane`). Make `readSurface`/`surfaceOf` read and write the float columns; add create-float, delete-float-when-empty (same transaction as the close or move that empties the tree), `moveToFloat`, `setGeometry`, `raise`. Surface kind switches become exhaustive over three kinds.
- `index.ts`: `floating?` input (l.39), the first-pane fallback `.where("floating", "=", 0)` (l.122), `defaultFloating` handling (l.134-183): create a float surface instead of a flag; `pane.create` refuses `floating` with `surfaceId`.
- `pane-rows.ts` (l.17, 35, 87, 112), `dock.ts` (l.315 `floating: false`), `test-support.ts` (l.61, 105, 134: the `panes.floating` column and row helper)
- new `migrations/0017_float_surfaces.ts` and `0017_float_surfaces.test.ts`, registered in `migrations/index.ts`: add `dx`, `dy`, `width`, `height`, `z` integer columns to `surfaces`; for every pane with `floating = 1`, create a float surface (`f_<id>`, cascade geometry in row order, tree a one-tab stack) and point the pane at it; drop `panes.floating` (rebuild like `0016`, since the FK graph changed). `0005_floating_panes.ts`, `0007_drop_float_geometry.ts` and `0016` stay as history.
- tests with float fixtures: `layout.test.ts`, `surface.test.ts`, `dock.test.ts`, `tabs.test.ts`; new tests for create, empty-deletes, move in and out, geometry clamp, raise.

`packages/kernel/db`: `src/schema.generated.ts` (regenerate with `bun run fix`; `Surfaces` gains the five columns, `Panes` loses `floating`); `scripts/gen/db.ts` only if it names them.

`packages/apps/server/src`:

- `app.ts` (l.386 `held.floating`; `contextPane` treats a float like a dock surface; create-float and delete-empty-float broadcast `state.surface` and `state.surfaceRemoved`)
- `snapshot.ts`, `state-sync.ts`, `live-sync.ts` (a float push needs no new kind)
- tests: `state-sync.test.ts`, `web-pane.test.ts`, `dock.test.ts`, `live-sync.test.ts`

`packages/apps/composition/src`:

- `server/routers/kernel.ts` (l.63 `floating: input.floating`; new `float.setGeometry`, `float.raise`, `pane.moveToFloat` beside `moveToDock` at l.143)
- `server/deps.ts` (l.33 `floating?`), `server/routers/catalog.ts` (l.11, 101: `defaultFloating` stays), `server/routers/kernel.test.ts`, `server/migrations/upgrade.test.ts` (path through 0017)
- `shared/kernel/panes.ts` (l.19-26 `floatSize` and `defaultFloating`: no change unless sizes change), `shared/kernel/commands.ts` (l.248 `floating.closeAll`: title stays), `shared/commands.test.ts` (l.74)

`packages/panes`: `terminal/src/server/runtime.test.ts`, `acp/src/server/methods.test.ts` (their `Pane` fixtures drop `floating`).

Outside packages: `packages/kernel/loader/src/ctl-guide.md` (new procedures), `scripts/live/smoke-server.ts` if it creates floats, `docs/architecture/layout.md` (l.111 "Floating panes are not maximized"; add the float surface and its lifecycle), `docs/glossary.md` (a **Float** row beside Placement, l.70), `docs/architecture/transport-and-client.md` (the new procedures).

### CLIENT lane

`packages/kernel/ui/src`:

- `store.ts` (`lastTiledFocusId` l.53-56, 149-156, 185, 407; l.418 `pane?.floating`; l.456-462 maximize check; `floating` becomes `paneSurfaceKind(surfaces, pane) === "float"`; new selector `floatSurfaces(state)`; `panesByWorkspace` projects float panes into the caller's workspace like dock panes)
- `core-commands.ts` (l.35-46 `isFloating` and `lastTiledFocusId`; l.249-251 `floating.closeAll` closes every pane whose surface is a float)
- `open.ts` (l.132-169: `placement: "float"` creates a new float; l.169 `source.floating` no longer blocks `tab` or `split`)
- `mobile.ts` (l.89-104: the silent-tab `Pane` literal drops `floating`; float panes join the dock group), `registration.ts` (l.15-16, 157-158 carry `floatSize`/`defaultFloating`: unchanged), `trpc.ts` (procedure map: `float.setGeometry`, `float.raise`, `pane.moveToFloat`), `types.ts`
- tests: `store.test.ts`, `core-commands.test.ts`, `open.test.ts`, `all-panes.test.ts`, `reveal.test.ts`, `keymap.test.ts`, `view.test.ts`, `pane-header.test.tsx`

`packages/kernel/shell/src`:

- `layout/FloatingLayer.tsx` (rewrite: one window per `floatSurfaces`, a `LayoutView` of the surface root inside, drag, resize, raise on pointer down through `float.setGeometry` / `float.raise`, `data-float-surface`), `layout/LayoutView.tsx` (l.205-209 maximize check; reuse for a float root), `layout/PaneHost.tsx` (l.93-94 `tiled`/`bodyDrop` no longer depend on `pane.floating`), `layout/pane-header-items.ts` (l.33-41 split, add-tab and move items allowed on floats; add "move to float"), `layout/pane-drag.ts` (a float root is a drop target; dropping on the layer's edge makes `pane.moveToFloat`), `index.ts` (l.6 export), `search/providers.ts` (l.86-87 badge from the surface kind), `search/css-hooks.tsx` (l.12-19 fixture), `search/manifest.tsx` (comment only)
- `mobile/usePaneGroups.ts`, `mobile/MobileShell.tsx` (float panes in the dock group; no windows)
- tests: `layout/layout-sizes.test.tsx`, `layout/pane-host.test.tsx`, `selection/selection-toolbar.test.tsx`, `search/search-pane.test.tsx`, `bar/fallback-bar.test.ts` (l.13), `mobile/MobileHeader.test.tsx`, `panes/mobile-preview.test.tsx`
- `biome.json` l.70 names `FloatingLayer.tsx` (an exception entry; keep the file name or update it)

`packages/apps/client`: `src/App.tsx` (l.3, 209 mount), `src/shell/pane-header.test.tsx`, `src/shell/keymap-hints.test.tsx`, `src/builtin.tsx` (comment only), `src/new-pane.ts` (no change). `css-hooks/scenarios.tsx` and `css-hooks/world.ts` belong to the CSS lane.

Pane packages (client): `Pane` fixtures lose `floating`: `terminal/src/client/{css-hooks.tsx,terminal-header.test.ts,list-pane.test.tsx,use-terminal-session.test.tsx}`, `explorer/src/client/{css-hooks.tsx,explorer-pane.test.tsx}`, `agents/src/client/css-hooks.tsx`, `media/src/client/{css-hooks.tsx,media-pane.test.tsx,index.test.ts}`, `web/src/client/{css-hooks.tsx,open-link.test.ts,web-pane.test.tsx}`, `navigator/src/client/{css-hooks.tsx,place.ts,navigator-pane.test.tsx,place.test.ts,recorder.test.ts,state.test.ts}` (place.ts l.47 `!pane.floating` becomes a surface-kind check), `git/src/client/{review-pane.test.tsx,manifest.test.tsx,diff-pane.test.tsx}`, `acp/src/client/{manifest.tsx,history.test.ts,quote-selection.test.ts,session.test.ts}` (manifest.tsx l.74-92 reads `lastTiledFocusId`: comment only unless the store renames it), `editor/src/client/{editor-pane.test.tsx,open-file.test.ts,markdown/markdown-pane.test.tsx}`. User-pane example `docs/examples/user-panes/tasks/src/client/{run-task.ts,runs.test.ts}` (l.63-65 `newest.floating`).

### CSS lane

- `packages/apps/client/src/index.css` (l.624-640: `floating-layer`, `floating-window`, the `--pane-ade-float-*` variables; frame, handle, resize grip, stacking by `z`)
- `scripts/gen/themes/**` (theme output per slot), `scripts/check/theme-slots.structural.ts` (l.35 slot list: add `floating-window-handle`, `floating-window-resize`)
- `packages/apps/client/css-hooks/scenarios.tsx` (l.403-411: the floating window scenario now seeds a float surface with a stack; l.516 `about`), `packages/apps/client/css-hooks/world.ts` (l.42 `floating: false`)
- `docs/css-hooks/README.md` (l.9: `--pane-ade-float-w`, `-h`, `-offset`), generated `docs/gen/css-hooks/`
- CLIENT must not edit `scenarios.tsx` or `world.ts`.

## Order

SERVER and CLIENT start now: core types, the wire and the procedure names are fixed. CSS follows the CLIENT lane's markup (the slots above). Tree is green when all three land.

## Open questions

1. A stored float whose tree no longer parses has no reset procedure; the plan leaves it logged and closed through `floating.closeAll`. SERVER lane: decide whether `surface.set` with `root: null` on a float should delete it (this plan assumes yes, the same rule as an empty tree).
