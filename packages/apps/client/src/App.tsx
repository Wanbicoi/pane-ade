import {
  FallbackBar,
  FloatingLayer,
  hasVisibleBar,
  KeymapHelp,
  KeymapHints,
  MobileShell,
  SelectionToolbar,
  useKeymapHints,
  useMobileDevice,
  WorkspaceLayout,
} from "@pane-ade/shell";
import { useClient, useClientState } from "@pane-ade/ui";
import {
  customCssChanged,
  paneViewStateSchema,
  receivePaneView,
  startEvalRunner,
  stateConfig,
  stateMobile,
  statePanes,
  stateSnapshot,
  stateSurface,
  stateSurfaceRemoved,
  useDockSides,
  useKeymap,
  workspaceRoot,
} from "@pane-ade/ui/host";
import { type ReactElement, useEffect } from "react";
import {
  discardForeignCache,
  dropCachedCssStyle,
  rememberCustomCss,
  restoredFromCache,
  startBootCacheWriter,
} from "./boot-cache.ts";
import { useSystemColorScheme } from "./color-scheme.ts";
import { applyCustomCss } from "./custom-css.ts";
import { LoadingScreen } from "./LoadingScreen.tsx";
import { watchServerRestart } from "./server-restart.ts";
import { watchUpgrade } from "./upgrade-notice.ts";

// @unit client.socket-bridge Bridge pushes into the store
// Each state push is validated before it reaches the store,
// so a malformed frame cannot desync the UI. The socket belongs to the
// runtime this shell was handed; closing the bridge closes the connection.
function useSocketBridge() {
  const runtime = useClient();
  useEffect(() => {
    const { push, socket } = runtime.client;
    const store = runtime.client.store;
    const offSnapshot = push.on("state.snapshot", stateSnapshot, (snapshot) => {
      // @call client.discard-foreign-cache Drop a cache from another server
      if (discardForeignCache(snapshot)) return;
      runtime.notifySnapshot(snapshot);
      store.getState().applySnapshot(snapshot);
      store.getState().setConnected(true);
    });

    const offConfig = push.on("state.config", stateConfig, (config) => {
      store.getState().applyConfig(config);
    });

    const offPanes = push.on("state.panes", statePanes, (message) => {
      const current = store.getState();
      const isActive = current.activeWorkspaceId === message.surfaceId;
      const previous = current.panes;
      current.applyPanes(message.surfaceId, message.panes, message.rev);
      if (isActive) {
        runtime.notifyPanesChanged(previous, message.panes);
      }
    });

    const offSurface = push.on("state.surface", stateSurface, (message) => {
      store.getState().applySurface(message.surface, message.rev, message.layoutError);
    });

    const offSurfaceRemoved = push.on("state.surfaceRemoved", stateSurfaceRemoved, (message) => {
      store.getState().applySurfaceRemoved(message.id, message.rev);
    });

    const offMobile = push.on("state.mobile", stateMobile, (message) => {
      store.getState().applyMobileView(message.workspaceId, message.view, message.rev);
    });

    // @call ui.receive-pane-view Take a pane's view state the server pushed
    const offView = push.on("state.view", paneViewStateSchema, (entry) => {
      receivePaneView(runtime.client, entry);
    });

    const offCustomCss = push.on("config.customCssChanged", customCssChanged, (message) => {
      store.getState().setCustomCss(message.present);
    });

    const offPushes = push.onAny((method, params) => {
      // NOTE: A user pane changed on disk: its bundle is rebuilt, so reload the shell.
      if (method === "panes.changed") {
        window.location.reload();
        return;
      }
      runtime.notifyPush(method, params);
    });

    // @call ui.eval-client Run the scripts `pane-ade eval` pushes, in this tab
    const offEval = startEvalRunner(push);
    const offCache = startBootCacheWriter(store);
    // @call client.reload-on-restart Reload when the reconnected socket serves a new server process
    const offRestart = watchServerRestart(runtime.client);
    // @call client.upgrade-notice Tell the user once that pane-ade was upgraded
    const offUpgrade = watchUpgrade(runtime.client);
    socket.connect();
    return () => {
      offRestart();
      offUpgrade();
      offCache();
      offSnapshot();
      offConfig();
      offPanes();
      offSurface();
      offSurfaceRemoved();
      offMobile();
      offView();
      offCustomCss();
      offEval();
      offPushes();
      // NOTE: Unmount (or a StrictMode remount) drops the connection; the next mount
      // opens a fresh one.
      socket.close();
    };
  }, [runtime]);
}

// @unit client.custom-css-effect Apply the custom stylesheet link and report readiness
// The shell waits for the first stylesheet load so it never paints
// with the headless fallback before the configured visuals arrive.
function useCustomCss(): boolean {
  const store = useClient().client.store;
  const booted = useClientState((s) => s.config !== null);
  const present = useClientState((s) => s.customCss);
  const rev = useClientState((s) => s.customCssRev);
  const settledRev = useClientState((s) => s.customCssSettledRev);
  const markCustomCssSettled = useClientState((s) => s.markCustomCssSettled);
  const scheme = useClientState((s) => s.colorScheme);
  const theme = useClientState((s) => s.themePreview);
  useSystemColorScheme();

  useEffect(() => {
    if (!booted) return;
    const css = { present, rev, scheme, theme };
    return applyCustomCss(css, () => {
      dropCachedCssStyle();
      markCustomCssSettled(rev);
      void rememberCustomCss(css, store);
    });
  }, [booted, present, rev, scheme, theme, markCustomCssSettled, store]);

  return settledRev !== null;
}

// @unit client.app Render the pane-ade shell (headless, custom CSS provides visuals)
// Holds the loading screen until config, the state snapshot, and the
// custom stylesheet are all ready, avoiding a flash of the empty shell. The
// runtime is supplied by `ClientProvider` at the composition root. A narrow
// viewport, or a pinned layout, renders the mobile view in place of the dock
// and the workspace layout; `app-shell` carries the mode in `data-shell`.
export function App(): ReactElement {
  useSocketBridge();
  const customCssReady = useCustomCss();
  // @call client.use-mobile-device Keep the mobile settings stored and pick the layout
  useMobileDevice();

  const config = useClientState((s) => s.config);
  const connected = useClientState((s) => s.connected);
  const keymap = config?.keymap;
  useKeymap(keymap ?? null);
  // @call client.use-keymap-hints Read the keys that continue a pending leader sequence
  const hints = useKeymapHints(keymap);

  const activeWorkspaceId = useClientState((s) => s.activeWorkspaceId);
  const layout = useClientState((s) => workspaceRoot(s, s.activeWorkspaceId));
  const showKeymapHelp = useClientState((s) => s.showKeymapHelp);
  const dockSides = useDockSides();
  const surfacePanes = useClientState((s) => s.surfacePanes);
  const shellMode = useClientState((s) => s.shellMode);
  const maximizedId = useClientState((s) => s.maximizedId);

  // A cached shell stands in for the first snapshot; live pushes replace it.
  const live = connected || restoredFromCache();
  if (config === null || !live || !customCssReady) return <LoadingScreen />;

  if (shellMode === "mobile") {
    return (
      <div data-pane-ade-slot="app-shell" data-shell="mobile">
        <main id="pane-ade-main" data-pane-ade-slot="main">
          {/* @call client.mobile-shell Render the phone's workspace's mobile view */}
          <MobileShell />
        </main>
        {/* @call client.selection-toolbar Offer the selection actions as a bottom sheet */}
        <SelectionToolbar sheet />
        {showKeymapHelp && <KeymapHelp config={keymap} />}
      </div>
    );
  }

  return (
    <div data-pane-ade-slot="app-shell" data-shell="desktop">
      {/* A maximized pane or tab covers the window, so the fallback bar stays hidden too. */}
      {!hasVisibleBar(dockSides, surfacePanes) && maximizedId === null && <FallbackBar />}
      <main id="pane-ade-main" data-pane-ade-slot="main">
        {activeWorkspaceId ? (
          <WorkspaceLayout root={layout} />
        ) : (
          <div data-pane-ade-slot="layout-empty">
            <p>no workspace yet — the first `pane-ade` run creates one from its cwd</p>
          </div>
        )}
        <FloatingLayer />
      </main>
      {/* @call client.selection-toolbar Offer the selection actions below the selection */}
      <SelectionToolbar sheet={false} />
      {showKeymapHelp && <KeymapHelp config={keymap} />}
      {/* @call client.keymap-hints Show the keys that continue the pending leader sequence */}
      {!showKeymapHelp && hints && <KeymapHints hints={hints} />}
    </div>
  );
}
