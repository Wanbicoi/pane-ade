import {
  activateLink,
  clientState,
  eventChord,
  fileWorkspaceId,
  findLinks,
  isActivateGesture,
  isLeaderEscape,
  type KeymapConfig,
  type Link,
  type Pane,
  paneTitle,
  reportError,
  shellWorkspaceId,
  subscribeClient,
  trpcMutate,
  trpcNotify,
  useClient,
  useClientState,
  useSelectionSource,
} from "@pane-ade/ui";
import { ClipboardAddon } from "@xterm/addon-clipboard";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { type ITheme, Terminal } from "@xterm/xterm";
import { type RefObject, useEffect, useRef } from "react";
import "@xterm/xterm/css/xterm.css";
import { terminalConfigSchema } from "../shared/config.ts";
import { terminalOutputPush, terminalStartedPush } from "../shared/messages.ts";
import { createLinkHandler, createLinkProvider } from "./links.ts";
import { setTermState, setTermTitle, useTerminalState } from "./state.ts";
import { readAnsiTheme } from "./theme.ts";

function readXtermStyle(): {
  theme: ITheme;
  fontFamily: string;
  fontSize: number;
} {
  const style = getComputedStyle(document.documentElement);
  const background = style.getPropertyValue("--pane-ade-terminal-bg").trim();
  const foreground = style.getPropertyValue("--pane-ade-terminal-fg").trim();
  const cursor = style.getPropertyValue("--pane-ade-terminal-cursor").trim();
  const cursorAccent = style.getPropertyValue("--pane-ade-terminal-cursor-accent").trim();
  const selection = style.getPropertyValue("--pane-ade-terminal-selection").trim();
  const fontFamily = style.getPropertyValue("--pane-ade-mono-font").trim();
  const fontSize = Number.parseInt(
    style.getPropertyValue("--pane-ade-terminal-font-size").trim(),
    10,
  );
  return {
    theme: {
      ...(background ? { background } : {}),
      ...(foreground ? { foreground } : {}),
      ...(cursor ? { cursor } : {}),
      ...(cursorAccent ? { cursorAccent } : {}),
      ...(selection ? { selectionBackground: selection } : {}),
      ...readAnsiTheme(style),
    },
    // NOTE: Canvas 2D does not resolve var(); pass the resolved stack.
    fontFamily: fontFamily === "" ? "ui-monospace, monospace" : fontFamily,
    fontSize: Number.isInteger(fontSize) && fontSize >= 8 && fontSize <= 32 ? fontSize : 13,
  };
}

// @unit terminal.apply-xterm-style Apply the custom CSS theme vars to a live xterm instance
// Re-reads computed vars when the shared stylesheet loader settles
// a CSS change, so live edits update terminals that are already mounted.
function applyXtermStyle(term: Terminal): void {
  // @call terminal.ansi-theme Read the 16-colour palette
  const xtermStyle = readXtermStyle();
  term.options.theme = { ...term.options.theme, ...xtermStyle.theme };
  term.options.fontFamily = xtermStyle.fontFamily;
  term.options.fontSize = xtermStyle.fontSize;
}

// @unit terminal.is-keymap-key Check whether a key belongs to the keymap
function isKeymapKey(event: KeyboardEvent, keymap: KeymapConfig, scope: string): boolean {
  const chord = eventChord(event);
  if (!chord) return false;
  // @call ui.leader-escape Type a repeated leader into the shell
  if (isLeaderEscape(event)) return false;
  if (chord === keymap.leader) return true;
  const binding = keymap.bindings[chord];
  if (binding && (binding.scope === undefined || binding.scope === scope)) return true;
  return false;
}

// @unit terminal.session Own the xterm instance, its wiring and its process for one pane
// Mounts xterm into the host, fits and resizes it with the pane,
// streams output and input, and starts or reports the process. Every
// listener, subscription and frame is released on unmount.
export function useTerminalSession(pane: Pane, hostRef: RefObject<HTMLDivElement | null>): void {
  const { push } = useClient().client;
  const keymap = useClientState((s) => s.config?.keymap);
  const keymapRef = useRef(keymap);
  keymapRef.current = keymap;
  const termRef = useRef<Terminal | null>(null);
  // @call ui.selection-source Tell the selection toolbar what the terminal has selected
  const selectionChanged = useSelectionSource(pane.id, () => {
    const text = termRef.current?.getSelection() ?? "";
    if (text.trim() === "") return undefined;
    return { text, cite: `terminal "${paneTitle(pane)}"` };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let lastSeq = -1;
    const xtermStyle = readXtermStyle();
    const term = new Terminal({
      cursorBlink: true,
      fontSize: xtermStyle.fontSize,
      fontFamily: xtermStyle.fontFamily,
      theme: xtermStyle.theme,
      allowProposedApi: true,
    });
    termRef.current = term;
    const showHover = (url: string | null): void => {
      if (term.element) term.element.title = url ?? "";
    };
    // @call ui.find-links-configured Find the URLs, paths and patterns in the output
    const find = (text: string) => findLinks(text, pane.type);
    const activate = (link: Link, event: MouseEvent): void => {
      if (!isActivateGesture(event)) return;
      // @call ui.activate-link Open the link
      activateLink(link, {
        workspaceId: fileWorkspaceId(clientState(), { surfaceId: pane.surfaceId }),
        sourcePaneId: pane.id,
      });
    };
    term.options.linkHandler = createLinkHandler({ find, activate, hover: showHover });
    const fit = new FitAddon();
    term.loadAddon(fit);
    // NOTE: A program that copies with OSC 52 (Claude Code, vim, tmux) writes to the browser clipboard.
    term.loadAddon(new ClipboardAddon());
    term.open(host);
    term.registerLinkProvider(createLinkProvider(term, { find, activate }));
    // NOTE: The WebGL renderer draws its glyphs too large wherever the device pixel
    // ratio is emulated (xterm.js #4728: browser device modes), and a phone view
    // is read-mostly, so the mobile view keeps xterm's DOM renderer.
    let webgl: WebglAddon | undefined;
    let gpuEnabled: boolean | undefined;
    // @unit terminal.follow-gpu Follow the GPU setting live without replacing the terminal or shell
    const syncRenderer = (): void => {
      const state = clientState();
      const config = terminalConfigSchema.parse(state.config?.sections.terminal);
      const enabled = config.gpuAcceleration && state.shellMode !== "mobile";
      if (enabled === gpuEnabled) return;
      gpuEnabled = enabled;
      if (!enabled) {
        webgl?.dispose();
        webgl = undefined;
        return;
      }
      let addon: WebglAddon | undefined;
      try {
        addon = new WebglAddon();
        term.loadAddon(addon);
        webgl = addon;
        addon.onContextLoss(() => {
          addon?.dispose();
          webgl = undefined;
        });
      } catch {
        addon?.dispose();
      }
    };
    // The GPU renderer is attached after the first frame: loading it before xterm has drawn leaves
    // xterm's scroll sync reading the renderer that is being replaced.
    const firstFrame = requestAnimationFrame(syncRenderer);
    const unsubRenderer = subscribeClient(syncRenderer);

    // @unit terminal.keymap-passthrough Let app shortcuts through instead of typing them into the shell
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      const activeKeymap = keymapRef.current;
      // @call terminal.is-keymap-key Check whether the key is an app shortcut
      return !activeKeymap || !isKeymapKey(event, activeKeymap, "terminal");
    });

    // @unit terminal.copy-on-select Copy the selection to the clipboard when the mouse is released
    // The browser keeps Ctrl+Shift+C for devtools, so a selection copies itself.
    const copySelection = (): void => {
      if (!term.hasSelection()) return;
      navigator.clipboard
        .writeText(term.getSelection())
        .catch((error: unknown) =>
          reportError(error, { source: "terminal.copy-on-select", severity: "warning" }),
        );
    };
    host.addEventListener("mouseup", copySelection);
    // xterm draws its selection itself, so the browser never reports it.
    const offSelection = term.onSelectionChange(selectionChanged);

    let disposed = false;
    let fitFrame = 0;
    const safeFit = (): void => {
      if (disposed || host.clientWidth === 0 || host.clientHeight === 0) return;
      try {
        fit.fit();
      } catch {}
    };
    const sendResize = (): void => {
      trpcNotify("terminal.resize", {
        paneId: pane.id,
        cols: term.cols,
        rows: term.rows,
      });
    };
    // @unit terminal.fit-and-resize Fit xterm to the pane and tell the shell its new size
    const fitNow = (): void => {
      safeFit();
      // @call terminal.resize Resize the PTY to the new columns and rows
      sendResize();
    };
    const scheduleFit = (): void => {
      cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(() => {
        if (disposed) return;
        fitNow();
      });
    };

    scheduleFit();
    // @unit terminal.refit-on-resize Refit whenever the pane changes size
    const observer = new ResizeObserver(() => {
      if (clientState().layoutResizing) return;
      // @call terminal.fit-and-resize Fit to the new size
      fitNow();
    });
    observer.observe(host);

    // NOTE: While a split or edge-bar handle is dragged no fit runs; one fit at the end
    // snaps the terminal to the final size. The kernel hides the body meanwhile.
    let wasResizing = clientState().layoutResizing;
    // @unit terminal.pause-during-drag Skip fitting while a split handle is dragged
    const unsubResize = subscribeClient((state) => {
      if (state.layoutResizing === wasResizing) return;
      wasResizing = state.layoutResizing;
      if (wasResizing) {
        cancelAnimationFrame(fitFrame);
      } else {
        // @call terminal.fit-and-resize Snap to the final size once the drag ends
        scheduleFit();
      }
    });

    // @unit terminal.send-input Send typed keys to the shell
    term.onData((data) => {
      // @call terminal.write Write the keys to the PTY
      trpcNotify("terminal.input", { paneId: pane.id, data });
    });
    // @call terminal.set-title Record the title the shell sets (OSC 0 or 2) for the pane header
    term.onTitleChange((title) => setTermTitle(pane.id, title));
    // @unit terminal.show-output Write pushed output into xterm and drop stale batches
    const write = (message: { paneId: string; data: string; seq: number }): void => {
      if (message.paneId !== pane.id) return;
      if (message.seq <= lastSeq) return;
      lastSeq = message.seq;
      term.write(message.data);
    };
    const offOutput = push.on("terminal.output", terminalOutputPush, write);
    // NOTE: A restarted session numbers its output from 1 again.
    // @unit terminal.reset-on-restart Clear the screen when the shell starts again
    const offStarted = push.on("terminal.started", terminalStartedPush, (message) => {
      if (message.paneId !== pane.id) return;
      lastSeq = -1;
      term.reset();
    });
    const offMessages = (): void => {
      offOutput();
      offStarted();
    };

    // NOTE: The shell's stylesheet loader reports every settled CSS revision
    // (first load, live edits, removal). Re-read the computed vars after a
    // change so xterm does not keep the theme it was constructed with.
    let lastCssSettledRev = clientState().customCssSettledRev;
    // @unit terminal.follow-theme Re-read the theme when custom CSS settles
    const unsubCssSettled = subscribeClient((state) => {
      if (state.customCssSettledRev !== lastCssSettledRev) {
        lastCssSettledRev = state.customCssSettledRev;
        // @call terminal.apply-xterm-style Apply the new colours and font
        if (disposed) return;
        applyXtermStyle(term);
        // NOTE: A new font changes the cell size but not the host size, so the observer stays silent.
        // @call terminal.fit-and-resize Refit so columns, rows and the PTY follow the new font
        scheduleFit();
      }
    });

    if (useTerminalState.getState().states[pane.id] !== "running") {
      setTermState(pane.id, "starting");
    }
    // NOTE: The PTY is spawned at the size sent here, and the server drops a resize for a session that
    // does not exist yet, so fit first or a new shell stays at xterm's default 80x24.
    safeFit();
    // @unit terminal.start-client Start or reattach the shell and replay its scrollback
    void trpcMutate("terminal.start", {
      // @call terminal.pane-runtime Attach to the session or start a new one
      paneId: pane.id,
      cols: term.cols,
      rows: term.rows,
      workspaceId: shellWorkspaceId(clientState()) ?? undefined,
    }).then((result) => {
      if (disposed) return;
      // NOTE: A layout change while the request was in flight was dropped; the session exists now.
      sendResize();
      // @call terminal.set-state Show the pane as exited when the process is gone
      if (!result.running) setTermState(pane.id, "exited");
      if (!result.replay) return;
      term.reset();
      lastSeq = result.replay.seq;
      term.write(result.replay.data);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(fitFrame);
      cancelAnimationFrame(firstFrame);
      observer.disconnect();
      host.removeEventListener("mouseup", copySelection);
      offSelection.dispose();
      offMessages();
      unsubResize();
      unsubRenderer();
      unsubCssSettled();
      termRef.current = null;
      // NOTE: xterm queues viewport work for the next frame; disposing before it runs makes that
      // callback throw. Tab switches can unmount a terminal a frame after it mounted, so
      // let the queued frame run first.
      requestAnimationFrame(() => requestAnimationFrame(() => term.dispose()));
    };
  }, [pane.id, pane.type, pane.surfaceId, hostRef, push, selectionChanged]);
}
