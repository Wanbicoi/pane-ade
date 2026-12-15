/*
 * The shell's half of the client host: it creates the runtime and the store, draws
 * the dock and the notification stack, and reads kernel state. A pane imports
 * `@pane-ade/ui` and never this entry; the `layers` gate step enforces it.
 */
export {
  clampDockSize,
  DOCK_DEFAULT_SIZE,
  DOCK_MAX_SIZE,
  DOCK_MIN_SIZE,
  DOCK_SIDES,
  findLayoutTab,
  layoutTabDefaultTitle,
  paneOfTab,
  paneSurfaceKind,
  panesOf,
  readKeepMounted,
  readKeepMountedMinutes,
  readShowSingleTab,
  readStackHeaderDefault,
  stackOf,
  stacksOf,
  type Tab,
  tabKey,
} from "@pane-ade/core";
export {
  customCssChanged,
  paneViewStateSchema,
  stateConfig,
  stateMobile,
  statePanes,
  stateSnapshot,
  stateSurface,
  stateSurfaceRemoved,
} from "@pane-ade/protocol";
export { ClientProvider } from "./ClientProvider.tsx";
export { type ClientStore, createUiClient, type UiClient } from "./client.ts";
export { startEvalRunner } from "./eval-runner.ts";
export { findPane } from "./find-pane.ts";
export { focusedPaneType, useKeymap } from "./keymap.ts";
export {
  duplicateMobilePane,
  loadMobileDevice,
  mobileViewOf,
  showMobilePane,
  startMobileDeviceWriter,
  updateMobileView,
} from "./mobile.ts";
export { type Notification, useNotifications } from "./notifications.ts";
export { reportPaneError } from "./panes.ts";
export { satisfyRequires } from "./requires.ts";
export { createClientRuntime, getRuntime } from "./runtime.ts";
export { paneOfDomSelection, readSelection } from "./selection.ts";
export { phoneWorkspaceId } from "./shell-workspace.ts";
export {
  floatPanes,
  floatSurfaces,
  maximizableRoots,
  shownRoots,
  workspaceRoot,
} from "./surfaces.ts";
export type {
  ArrangeMode,
  DockSide,
  DockSurface,
  LayoutError,
  LayoutNode,
  PaneDrag,
  StackHeader,
  Surface,
} from "./types.ts";
export { ErrorBoundary } from "./ui/ErrorBoundary.tsx";
export { NotificationStack } from "./ui/NotificationStack.tsx";
export { useDockSides } from "./use-dock-sides.ts";
export { receivePaneView } from "./view.ts";
