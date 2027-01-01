import { paneSurfaceKind } from "@pane-ade/core";
import { EMPTY_MOBILE_VIEW, type MobileAction, type MobileView } from "@pane-ade/core/mobile-view";
import { z } from "zod";
import { clientState } from "./active.ts";
import { fileWorkspaceId } from "./file-workspace.ts";
import { findPane } from "./find-pane.ts";
import { reportError } from "./notifications.ts";
import { phoneWorkspaceId } from "./shell-workspace.ts";
import type { ClientState, MobileDevice, ShellMode } from "./store.ts";
import { trpcMutate, trpcSend } from "./trpc.ts";
import type { Pane } from "./types.ts";

const STORAGE_KEY = "pane-ade.mobile-device.v1";

/** The pane type that shows a workspace's mobile view in a phone-sized frame on the desktop. */
const MOBILE_PREVIEW_TYPE = "mobile-preview";

const mobileDeviceSchema = z.object({
  override: z.enum(["desktop", "mobile"]).optional(),
  workspaceId: z.string().nullable().default(null),
});

// @unit ui.mobile-view-of A workspace's mobile view, empty before it showed any pane
export function mobileViewOf(
  state: Pick<ClientState, "mobileViews">,
  workspaceId: string | null,
): MobileView {
  return (workspaceId === null ? undefined : state.mobileViews[workspaceId]) ?? EMPTY_MOBILE_VIEW;
}

// @unit ui.workspace-panes The panes of one workspace, from the active list or the ones fetched
export function workspacePanes(
  state: Pick<ClientState, "activeWorkspaceId" | "panes" | "panesByWorkspace">,
  workspaceId: string,
): Pane[] {
  return workspaceId === state.activeWorkspaceId
    ? state.panes
    : (state.panesByWorkspace[workspaceId] ?? []);
}

// @unit ui.mobile-workspace-for The workspace whose mobile view handles a request, or null when none does
// It is the phone's workspace when the shell itself is the mobile view, and the
// workspace of the preview pane a request comes from (a desktop preview).
export function mobileWorkspaceFor(fromPaneId?: string): string | null {
  const state = clientState();
  const from = fromPaneId === undefined ? undefined : findPane(state, fromPaneId);
  // @call ui.file-workspace-id Name the workspace the preview pane works in
  if (from?.type === MOBILE_PREVIEW_TYPE) return fileWorkspaceId(state, from);
  return state.shellMode === "mobile" ? phoneWorkspaceId(state) : null;
}

// @unit ui.mobile-update Ask the server to change a workspace's mobile view
// Every phone shares the view, so nothing changes here until the server's push
// arrives; two phones cannot disagree about what the other did. With no
// workspace there is no view to change.
function updateMobileView(workspaceId: string | null, action: MobileAction): void {
  if (workspaceId === null) return;
  // @call layout.service-mobile-action Change the shared view
  // A request that raced a closed pane is refused; it is a warning, one toast however many arrive.
  trpcSend("mobile.update", { workspaceId, action }, { severity: "warning", key: "mobile.update" });
}

/**
 * The workspace a mobile bar command acts on: the `workspaceId` the bar gives it (a preview
 * pane's own view), else the one the shell shows as its mobile view, else none.
 */
function barWorkspace(args?: Record<string, unknown>): string | null {
  return typeof args?.workspaceId === "string" ? args.workspaceId : mobileWorkspaceFor();
}

// @unit ui.mobile-step Walk the shared view's history one stop back or forward
// A command of the mobile bar: it stops at either end of the history.
export function stepMobileView(kind: "back" | "forward", args?: Record<string, unknown>): void {
  const state = clientState();
  const workspaceId = barWorkspace(args);
  const view = mobileViewOf(state, workspaceId);
  const blocked = kind === "back" ? view.index <= 0 : view.index >= view.history.length - 1;
  if (blocked) return;
  // @call ui.mobile-update Move one stop in the shared view
  updateMobileView(workspaceId, { kind });
}

// @unit ui.open-all-panes Open the all-panes list of a workspace's mobile view
export function openAllPanes(args?: Record<string, unknown>): void {
  clientState().setAllPanesOf(barWorkspace(args));
}

interface ShowMobilePaneOptions {
  /** False keeps keyboard focus where it is (a list the user is browsing). */
  focus?: boolean;
}

// @unit ui.show-mobile-pane Show a pane in its workspace's mobile view, and focus it when the shell is the phone's own
// A pane of the dock is shown in the phone's workspace; any other pane in the
// view of the workspace that owns it, and the phone moves there. The phone's
// own view also focuses the pane, so the keymap and the commands act on what
// is on screen; a desktop preview leaves focus where the pointer puts it.
export function showMobilePane(paneId: string, options: ShowMobilePaneOptions = {}): void {
  const state = clientState();
  const pane = findPane(state, paneId);
  const workspaceId =
    pane && paneSurfaceKind(state.surfaces, pane) === "workspace"
      ? pane.surfaceId
      : phoneWorkspaceId(state);
  if (workspaceId === null) return;
  if (state.shellMode === "mobile" && workspaceId !== phoneWorkspaceId(state)) {
    state.setMobileDevice({ ...state.mobileDevice, workspaceId });
  }
  updateMobileView(workspaceId, { kind: "show", paneId });
  if (options.focus !== false && state.shellMode === "mobile") state.focus(paneId);
}

// @unit ui.create-mobile-pane Create a pane in a workspace as a silent tab
// A mobile view has no stacks and no floating layer: the pane joins the outermost first stack
// without becoming its active tab, never floating, so the desktop keeps what it shows.
// A pane made from another pane names it as its opener.
export function createMobilePane(
  workspaceId: string,
  type: string,
  config: unknown,
  openedBy?: string,
): Promise<Pane | null> {
  // @call server.app-create-pane Create the pane in the workspace as a silent tab
  return trpcMutate("pane.create", {
    type,
    config,
    surfaceId: workspaceId,
    floating: false,
    activate: false,
    ...(openedBy === undefined ? {} : { openedBy }),
  });
}

// @unit ui.duplicate-mobile-pane Show a plain copy of a pane, with its type and config, in the mobile view
// The phone has no tab layout to place the copy in. A failed create is reported as a toast.
export async function duplicateMobilePane(pane: Pane): Promise<void> {
  // @call ui.file-workspace-id Name the workspace the pane works in
  const workspaceId = fileWorkspaceId(clientState(), pane);
  if (workspaceId === null) return;
  try {
    // @call ui.create-mobile-pane Create the copy
    const copy = await createMobilePane(workspaceId, pane.type, pane.config);
    if (copy) showMobilePane(copy.id);
  } catch (error) {
    reportError(error, { source: "mobile.duplicate" });
  }
}

// @unit ui.toggle-mobile-view Pin the shell to the other view, whatever the screen width says
// The pin is stored on this device, so it lasts across reloads; the store
// derives the shell mode from it at once.
export function toggleMobileView(): void {
  const state = clientState();
  const override: ShellMode = state.shellMode === "mobile" ? "desktop" : "mobile";
  state.setMobileDevice({ ...state.mobileDevice, override });
}

// @unit ui.load-mobile-device Read this device's mobile settings from storage
// Unreadable or malformed storage is an expected answer: no settings yet.
export function loadMobileDevice(): MobileDevice {
  try {
    const parsed = mobileDeviceSchema.safeParse(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? ""),
    );
    return parsed.success ? parsed.data : { workspaceId: null };
  } catch {
    return { workspaceId: null };
  }
}

// @unit ui.start-mobile-device-writer Store the device's mobile settings whenever they change, until stopped
export function startMobileDeviceWriter(store: {
  getState(): Pick<ClientState, "mobileDevice">;
  subscribe(listener: (state: Pick<ClientState, "mobileDevice">) => void): () => void;
}): () => void {
  let last = store.getState().mobileDevice;
  return store.subscribe((state) => {
    if (state.mobileDevice === last) return;
    last = state.mobileDevice;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.mobileDevice));
    } catch {
      // Unavailable or full: the settings last until reload.
    }
  });
}
