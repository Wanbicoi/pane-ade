import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { clientState, seedClientState } from "@pane-ade/ui";

import {
  ClientProvider,
  createTestRuntime,
  fakeTrpc,
  readSelection,
} from "@pane-ade/ui/test-support";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { terminalClientManifest } from "./manifest.tsx";
import { TerminalPane } from "./TerminalPane.tsx";

const HOST_WIDTH = 800;

// NOTE: A stand-in for xterm: the column count follows the font size the way a real fit does, so a
// font change that skips the refit leaves the old columns behind.
class FakeTerminal {
  static built = 0;
  cols = 80;
  rows = 24;
  options: Record<string, unknown> = {};
  element = null;
  constructor(options: Record<string, unknown> = {}) {
    FakeTerminal.built += 1;
    this.options = { ...options };
  }
  loadAddon(addon: { activate?: (term: FakeTerminal) => void }): void {
    addon.activate?.(this);
  }
  open(): void {}
  registerLinkProvider(): void {}
  attachCustomKeyEventHandler(): void {}
  hasSelection(): boolean {
    return false;
  }
  static selected = "";
  getSelection(): string {
    return FakeTerminal.selected;
  }
  onSelectionChange(): { dispose(): void } {
    return { dispose: () => {} };
  }
  onData(): void {}
  onTitleChange(): { dispose: () => void } {
    return { dispose: () => {} };
  }
  write(): void {}
  reset(): void {}
  dispose(): void {}
}

class FakeFitAddon {
  private term: FakeTerminal | null = null;
  activate(term: FakeTerminal): void {
    this.term = term;
  }
  fit(): void {
    const fontSize = Number(this.term?.options.fontSize ?? 13);
    if (this.term) this.term.cols = Math.floor(HOST_WIDTH / fontSize);
  }
}

class FakeAddon {}

class FakeWebglAddon {
  static built = 0;
  static disposed = 0;
  static failNext = false;
  dispose(): void {
    FakeWebglAddon.disposed += 1;
  }
  onContextLoss(): void {}
  constructor() {
    if (FakeWebglAddon.failNext) {
      FakeWebglAddon.failNext = false;
      throw new Error("WebGL2 is unavailable");
    }
    FakeWebglAddon.built += 1;
  }
}

mock.module("@xterm/xterm", () => ({ Terminal: FakeTerminal }));
mock.module("@xterm/addon-fit", () => ({ FitAddon: FakeFitAddon }));
mock.module("@xterm/addon-webgl", () => ({ WebglAddon: FakeWebglAddon }));
mock.module("@xterm/addon-clipboard", () => ({ ClipboardAddon: FakeAddon }));
mock.module("@xterm/xterm/css/xterm.css", () => ({}));

const NOW = 1_700_000_000_000;
const sizeDescriptors = ["clientWidth", "clientHeight"] as const;

beforeEach(() => {
  FakeWebglAddon.failNext = false;
  FakeTerminal.selected = "";
  // happy-dom has no layout, so give every element a size or the fit is skipped as hidden.
  for (const name of sizeDescriptors) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value: 100 });
  }
  document.documentElement.style.setProperty("--pane-ade-terminal-font-size", "10");
});

afterEach(() => {
  cleanup();
  for (const name of sizeDescriptors) {
    Reflect.deleteProperty(HTMLElement.prototype, name);
  }
  document.documentElement.style.removeProperty("--pane-ade-terminal-font-size");
});

function mountTerminal(
  options: { shellMode?: "desktop" | "mobile"; gpuAcceleration?: boolean } = {},
): {
  resizes: () => unknown[];
} {
  const { shellMode = "desktop", gpuAcceleration = true } = options;
  const trpc = fakeTrpc({ mutate: () => ({ running: true, replay: null }) });
  const runtime = createTestRuntime([terminalClientManifest], { trpc: trpc.client });
  const pane = {
    id: "p1",
    surfaceId: "w1",
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
  seedClientState({
    panes: [pane],
    panesByWorkspace: { w1: [pane] },
    customCssSettledRev: 0,
    shellMode,
    config: {
      keymap: { leader: "Space", timeoutMs: 1000, bindings: {} },
      sections: { terminal: { gpuAcceleration } },
    },
  });
  render(
    <ClientProvider runtime={runtime}>
      <TerminalPane pane={pane} />
    </ClientProvider>,
  );
  return {
    resizes: () =>
      trpc.notified.filter((call) => call.path === "terminal.resize").map((call) => call.input),
  };
}

// rules: RC-39 exception. xterm draws to a canvas, so the terminal.resize call that tells the
// shell its new size is the only observable outcome of a refit.
describe("useTerminalSession", () => {
  test("switches GPU rendering live without recreating the terminal", async () => {
    const before = FakeWebglAddon.built;
    const disposed = FakeWebglAddon.disposed;
    const { resizes } = mountTerminal({ gpuAcceleration: false });
    await waitFor(() => expect(resizes().length).toBeGreaterThan(0));
    expect(FakeWebglAddon.built).toBe(before);
    const terminals = FakeTerminal.built;
    const setGpu = (gpuAcceleration: boolean): void => {
      const config = clientState().config;
      if (!config) throw new Error("Missing config");
      act(() =>
        seedClientState({ config: { ...config, sections: { terminal: { gpuAcceleration } } } }),
      );
    };
    setGpu(true);
    expect(FakeWebglAddon.built).toBe(before + 1);
    setGpu(false);
    expect(FakeWebglAddon.disposed).toBe(disposed + 1);
    setGpu(true);
    expect(FakeWebglAddon.built).toBe(before + 2);
    expect(FakeTerminal.built).toBe(terminals);
  });
  test("fits the terminal to the pane when it opens", async () => {
    const { resizes } = mountTerminal();

    await waitFor(() => expect(resizes().at(-1)).toMatchObject({ paneId: "p1", cols: 80 }));
  });

  test("loads the WebGL renderer on the desktop and keeps the DOM renderer in the mobile view", async () => {
    const before = FakeWebglAddon.built;
    const desktop = mountTerminal({ shellMode: "desktop" });
    await waitFor(() => expect(desktop.resizes().length).toBeGreaterThan(0));
    expect(FakeWebglAddon.built).toBe(before + 1);
    cleanup();

    const mobile = mountTerminal({ shellMode: "mobile" });
    await waitFor(() => expect(mobile.resizes().length).toBeGreaterThan(0));
    expect(FakeWebglAddon.built).toBe(before + 1);
  });

  test("the WebGL renderer loads after the terminal's first frame, not while it mounts", async () => {
    const before = FakeWebglAddon.built;
    const { resizes } = mountTerminal({ shellMode: "desktop" });
    expect(FakeWebglAddon.built).toBe(before);
    await waitFor(() => expect(resizes().length).toBeGreaterThan(0));
    await waitFor(() => expect(FakeWebglAddon.built).toBe(before + 1));
  });

  test("falls back to the DOM renderer when WebGL2 is unavailable", async () => {
    const before = FakeWebglAddon.built;
    FakeWebglAddon.failNext = true;
    const { resizes } = mountTerminal();
    await waitFor(() => expect(resizes().length).toBeGreaterThan(0));
    expect(FakeWebglAddon.built).toBe(before);
  });

  test("a font change refits the terminal and resizes the shell", async () => {
    const { resizes } = mountTerminal();
    await waitFor(() => expect(resizes().length).toBeGreaterThan(0));

    document.documentElement.style.setProperty("--pane-ade-terminal-font-size", "20");
    act(() => clientState().markCustomCssSettled(1));

    await waitFor(() => expect(resizes().at(-1)).toMatchObject({ paneId: "p1", cols: 40 }));
  });

  test("the terminal's selection reads as its text, cited by the terminal's title", async () => {
    const { resizes } = mountTerminal();
    await waitFor(() => expect(resizes().length).toBeGreaterThan(0));
    expect(readSelection("p1")).toBeUndefined();

    FakeTerminal.selected = "npm ERR! missing script: build";

    expect(readSelection("p1")).toEqual({
      text: "npm ERR! missing script: build",
      cite: 'terminal "terminal"',
    });
  });
});
