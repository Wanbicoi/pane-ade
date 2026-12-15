import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { LayoutNode, Surface, Workspace } from "@pane-ade/core";

const originalDocument = globalThis.document;
function restoreDocument(): void {
  if (originalDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    (globalThis as { document: typeof originalDocument }).document = originalDocument;
  }
}
afterAll(restoreDocument);

const sent: Array<{ path: string; input: unknown }> = [];
mock.module("./trpc.ts", () => ({
  trpcSend: (path: string, input: unknown) => sent.push({ path, input }),
  trpcMutate: async () => undefined,
  createTrpcClient: () => ({
    query: async () => undefined,
    mutate: async () => undefined,
    send: () => undefined,
    notify: () => undefined,
  }),
}));

const { CORE_COMMANDS } = await import("./core-commands.ts");
const { useNotifications } = await import("./notifications.ts");
const { createUiClient } = await import("./client.ts");
const { setActiveClient } = await import("./active.ts");
const { workbench } = await import("./workbench.ts");

const client = createUiClient();
const useStore = client.store;
setActiveClient(client);

function ws(id: string): Workspace {
  return {
    id,
    name: id,
    host: "local",
    icon: "folder-open",
    path: `/${id}`,
    createdAt: 0,
    updatedAt: 0,
  };
}

const WORKSPACES = [ws("a"), ws("b"), ws("c")];

function workspaceSurface(id: string, root: LayoutNode | null): Record<string, Surface> {
  return { [id]: { id, kind: "workspace", root } };
}

function activate(active: string) {
  useStore.setState({ workspaces: WORKSPACES, activeWorkspaceId: active });
}

const run = (id: string, args?: Record<string, unknown>) => CORE_COMMANDS[id]?.(args);
const lastActivated = () =>
  (sent.at(-1)?.input as { workspaceId: string } | undefined)?.workspaceId;

const initialState = useStore.getState();

beforeEach(() => {
  useStore.setState(initialState, true);
  sent.length = 0;
});

function addWith(answers: Array<{ value: string } | null>, args?: Record<string, unknown>) {
  const asked: unknown[] = [];
  const queue = [...answers];
  const session = spyOn(workbench, "pickSession").mockImplementation(((
    chain: (pick: (request: unknown) => Promise<unknown>) => Promise<unknown>,
  ) =>
    chain(async (request) => {
      asked.push(request);
      return queue.shift() ?? null;
    })) as never);
  run("workspace.add", args);
  return { asked, restore: () => session.mockRestore() };
}

function configureHosts(sections: Record<string, unknown>): void {
  useStore.setState({
    config: { keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} }, sections },
  });
}

describe("workspace.add", () => {
  test("with no hosts configured it asks only for the folder and adds it with the server's default", async () => {
    const { asked, restore } = addWith([{ value: "/srv/app" }]);
    try {
      await Bun.sleep(10);
      expect(asked).toEqual([{ kind: "folder" }]);
      expect(sent.at(-1)).toEqual({ path: "workspace.create", input: { path: "/srv/app" } });
    } finally {
      restore();
    }
  });

  test("with hosts configured it asks for the host, then the folder on it", async () => {
    configureHosts({ hosts: { troy: { type: "ssh", destination: "troy@localhost" } } });
    const { asked, restore } = addWith([{ value: "troy" }, { value: "/home/troy/app" }]);
    try {
      await Bun.sleep(10);
      expect(asked).toEqual([{ kind: "host" }, { kind: "folder", options: { host: "troy" } }]);
      expect(sent.at(-1)).toEqual({
        path: "workspace.create",
        input: { path: "/home/troy/app", host: "troy" },
      });
    } finally {
      restore();
    }
  });

  test("a command that names a host skips the host step", async () => {
    configureHosts({ hosts: { troy: { type: "ssh", destination: "troy@localhost" } } });
    const { asked, restore } = addWith([{ value: "/srv/app" }], { host: "troy" });
    try {
      await Bun.sleep(10);
      expect(asked).toEqual([{ kind: "folder", options: { host: "troy" } }]);
      expect(sent.at(-1)).toEqual({
        path: "workspace.create",
        input: { path: "/srv/app", host: "troy" },
      });
    } finally {
      restore();
    }
  });

  test("a host that is not a name is ignored, so a bad argument cannot send an odd workspace", async () => {
    const { restore } = addWith([{ value: "/srv/app" }], { host: 7 });
    try {
      await Bun.sleep(10);
      expect(sent.at(-1)).toEqual({ path: "workspace.create", input: { path: "/srv/app" } });
    } finally {
      restore();
    }
  });

  test("giving up on the host ends the chain before any folder is asked", async () => {
    configureHosts({ hosts: { troy: { type: "ssh", destination: "troy@localhost" } } });
    const { asked, restore } = addWith([null]);
    try {
      await Bun.sleep(10);
      expect(asked).toEqual([{ kind: "host" }]);
      expect(sent).toEqual([]);
    } finally {
      restore();
    }
  });

  test("nothing is added when the user gives up on the folder", async () => {
    const { restore } = addWith([null], { host: "troy" });
    try {
      await Bun.sleep(10);
      expect(sent).toEqual([]);
    } finally {
      restore();
    }
  });
});

describe("workspace slots follow the list order", () => {
  test("slot 2 is the second workspace", () => {
    activate("a");
    run("workspace.activateSlot", { index: 2 });
    expect(lastActivated()).toBe("b");
  });

  test("slot 3 is the third workspace", () => {
    activate("a");
    run("workspace.activateSlot", { index: 3 });
    expect(lastActivated()).toBe("c");
  });

  test("an empty slot does nothing", () => {
    activate("a");
    run("workspace.activateSlot", { index: 4 });
    expect(sent).toEqual([]);
  });
});

describe("workspace next and prev follow the list order", () => {
  test("next walks a, b, c and wraps", () => {
    activate("a");
    run("workspace.next");
    expect(lastActivated()).toBe("b");
    activate("b");
    run("workspace.next");
    expect(lastActivated()).toBe("c");
    activate("c");
    run("workspace.next");
    expect(lastActivated()).toBe("a");
  });

  test("prev wraps from the first workspace to the last", () => {
    activate("a");
    run("workspace.prev");
    expect(lastActivated()).toBe("c");
  });
});

describe("tab commands act on the focused pane's stack", () => {
  function focusInStack(focused: string, active = focused) {
    useStore.setState({
      activeWorkspaceId: "a",
      surfaces: workspaceSurface("a", {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "stack", tabs: [{ pane: "t1" }, { pane: "t2" }, { pane: "t3" }], active },
          { type: "stack", tabs: [{ pane: "solo" }], active: "solo" },
        ],
      }),
      focusedPaneId: focused,
    });
  }

  test("tab.next activates and focuses the following tab, wrapping at the end", () => {
    focusInStack("t2");
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "t3" } });
    expect(useStore.getState().focusedPaneId).toBe("t3");
    focusInStack("t3");
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "t1" } });
  });

  test("tab.prev activates the preceding tab, wrapping at the start", () => {
    focusInStack("t1");
    run("tab.prev");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "t3" } });
  });

  test("a one-tab stack has no next or previous tab", () => {
    focusInStack("solo");
    run("tab.next");
    run("tab.prev");
    expect(sent).toEqual([]);
  });

  function focusInSplitTab(focused: string) {
    useStore.setState({
      activeWorkspaceId: "a",
      surfaces: workspaceSurface("a", {
        type: "stack",
        tabs: [
          {
            id: "lt",
            layout: {
              type: "split",
              dir: "horizontal",
              children: [
                { type: "stack", tabs: [{ pane: "s1" }], active: "s1" },
                { type: "stack", tabs: [{ pane: "s2" }], active: "s2" },
              ],
            },
          },
          { pane: "other" },
        ],
        active: "lt",
      }),
      focusedPaneId: focused,
    });
  }

  test("a pane alone in a split layout tab steps the strip around that tab", () => {
    focusInSplitTab("s1");
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "other" } });
    expect(useStore.getState().focusedPaneId).toBe("other");
  });

  test("a pane alone in a split layout tab moves that layout tab along the strip", () => {
    focusInSplitTab("s1");
    run("tab.moveNext");
    expect(sent.at(-1)).toEqual({
      path: "pane.moveTab",
      input: { paneId: "s1", delta: 1, layoutTabId: "lt" },
    });
  });

  test("tab.moveNext and tab.movePrev shift the focused tab", () => {
    focusInStack("t2");
    run("tab.moveNext");
    expect(sent.at(-1)).toEqual({ path: "pane.moveTab", input: { paneId: "t2", delta: 1 } });
    run("tab.movePrev");
    expect(sent.at(-1)).toEqual({ path: "pane.moveTab", input: { paneId: "t2", delta: -1 } });
  });

  test("tab.new adds a duplicate tab beside the focused pane", () => {
    focusInStack("t2");
    run("tab.new");
    expect(sent.at(-1)).toEqual({ path: "pane.addTab", input: { paneId: "t2" } });
  });

  test("tab.close closes the focused tab", () => {
    focusInStack("t2");
    run("tab.close");
    expect(sent.at(-1)).toEqual({ path: "pane.close", input: { paneId: "t2" } });
  });

  test("with nothing focused the tab commands do nothing", () => {
    useStore.setState({ focusedPaneId: null });
    run("tab.next");
    run("tab.new");
    expect(sent).toEqual([]);
  });
});

describe("stack header commands set the focused stack's header position", () => {
  function focusOn(paneId: string | null) {
    useStore.setState({
      activeWorkspaceId: "a",
      surfaces: workspaceSurface("a", {
        type: "stack",
        tabs: [{ pane: "t1" }, { pane: "t2" }],
        active: "t1",
      }),
      focusedPaneId: paneId,
    });
  }

  test.each([
    ["stack.headerTop", "top"],
    ["stack.headerBottom", "bottom"],
    ["stack.headerLeft", "left"],
    ["stack.headerRight", "right"],
  ])("%s sends %s", (command, header) => {
    focusOn("t2");
    run(command);
    expect(sent.at(-1)).toEqual({ path: "pane.setStackHeader", input: { paneId: "t2", header } });
  });

  test("stack.headerDefault clears the override", () => {
    focusOn("t2");
    run("stack.headerDefault");
    expect(sent.at(-1)).toEqual({
      path: "pane.setStackHeader",
      input: { paneId: "t2", header: null },
    });
  });

  test("with nothing focused they do nothing", () => {
    focusOn(null);
    run("stack.headerLeft");
    expect(sent).toEqual([]);
  });
});

describe("dock commands", () => {
  const dockPane = {
    id: "d1",
    surfaceId: "dock:left",
    type: "demo",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };

  function focusInDock(focused: string) {
    useStore.setState({
      activeWorkspaceId: "a",
      surfacePanes: [dockPane],
      surfaces: {
        ...workspaceSurface("a", null),
        "dock:left": {
          id: "dock:left",
          kind: "dock",
          side: "left",
          order: 0,
          root: {
            type: "stack",
            tabs: [{ pane: "d1" }, { pane: "d2" }, { pane: "d3" }],
            active: focused,
          },
        },
      },
      focusedPaneId: focused,
    });
  }

  test("dock.toggleCollapse asks the server to toggle the dock", () => {
    run("dock.toggleCollapse");
    expect(sent.at(-1)).toEqual({ path: "dock.toggleCollapse", input: undefined });
  });

  test("layout.reset asks the server to reseed the dock", () => {
    run("layout.reset");
    expect(sent.at(-1)).toEqual({ path: "dock.reset", input: undefined });
  });

  test("tab commands work on the focused pane's dock stack", () => {
    focusInDock("d2");
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "d3" } });
    focusInDock("d2");
    run("tab.moveNext");
    expect(sent.at(-1)).toEqual({ path: "pane.moveTab", input: { paneId: "d2", delta: 1 } });
    run("stack.headerLeft");
    expect(sent.at(-1)).toEqual({
      path: "pane.setStackHeader",
      input: { paneId: "d2", header: "left" },
    });
  });

  test("closing a focused dock pane closes just that pane", () => {
    focusInDock("d1");
    run("pane.close");
    expect(sent.at(-1)).toEqual({ path: "pane.close", input: { paneId: "d1" } });
  });
});

describe("layout commands act on a focused float pane like a workspace pane", () => {
  const paneOf = (id: string, surfaceId: string, type = "demo") => ({
    id,
    surfaceId,
    type,
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  });

  /** A workspace pane t1 and a float f_1 holding tabs g1 g2 g3 (g2 active), a palette in f_p. */
  function inFloat(focused: string) {
    useStore.setState({
      activeWorkspaceId: "a",
      panes: [paneOf("t1", "a")],
      surfacePanes: [
        paneOf("g1", "f_1"),
        paneOf("g2", "f_1"),
        paneOf("g3", "f_1"),
        paneOf("palette", "f_p", "search"),
      ],
      surfaces: {
        ...workspaceSurface("a", { type: "stack", tabs: [{ pane: "t1" }], active: "t1" }),
        f_1: {
          id: "f_1",
          kind: "float",
          root: {
            type: "stack",
            tabs: [{ pane: "g1" }, { pane: "g2" }, { pane: "g3" }],
            active: "g2",
          },
          dx: 0,
          dy: 0,
          width: 560,
          height: 360,
          z: 1,
        },
        f_p: {
          id: "f_p",
          kind: "float",
          root: { type: "stack", tabs: [{ pane: "palette" }], active: "palette" },
          dx: 0,
          dy: 0,
          width: 560,
          height: 360,
          z: 2,
        },
      },
      focusedPaneId: focused,
      lastWorkFocusId: "g2",
    });
  }

  test("tab commands act on the focused float stack", () => {
    inFloat("g2");
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "g3" } });
    inFloat("g2");
    run("tab.prev");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "g1" } });
    inFloat("g2");
    run("tab.moveNext");
    expect(sent.at(-1)).toEqual({ path: "pane.moveTab", input: { paneId: "g2", delta: 1 } });
    run("tab.movePrev");
    expect(sent.at(-1)).toEqual({ path: "pane.moveTab", input: { paneId: "g2", delta: -1 } });
    run("tab.new");
    expect(sent.at(-1)).toEqual({ path: "pane.addTab", input: { paneId: "g2" } });
    run("tab.close");
    expect(sent.at(-1)).toEqual({ path: "pane.close", input: { paneId: "g2" } });
  });

  test("stack commands nest, unnest and set the header of the focused float stack", () => {
    inFloat("g2");
    run("stack.nest");
    expect(sent.at(-1)).toEqual({
      path: "pane.move",
      input: { paneId: "g3", targetId: "g2", zone: "nest" },
    });
    run("stack.unnest");
    expect(sent.at(-1)).toEqual({ path: "pane.unnest", input: { paneId: "g2" } });
    run("stack.headerBottom");
    expect(sent.at(-1)).toEqual({
      path: "pane.setStackHeader",
      input: { paneId: "g2", header: "bottom" },
    });
    run("stack.headerDefault");
    expect(sent.at(-1)).toEqual({
      path: "pane.setStackHeader",
      input: { paneId: "g2", header: null },
    });
  });

  test("split commands split the focused float pane", () => {
    inFloat("g2");
    run("pane.splitDown");
    expect(sent.at(-1)).toEqual({
      path: "pane.split",
      input: { paneId: "g2", dir: "vertical" },
    });
    run("pane.splitRight");
    expect(sent.at(-1)).toEqual({
      path: "pane.split",
      input: { paneId: "g2", dir: "horizontal" },
    });
  });

  test("maximize leaves a float pane alone, since a float is never maximized", () => {
    inFloat("g2");
    run("pane.toggleMax");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("a command run from the palette acts on the pane focused before it", () => {
    inFloat("palette");
    run("stack.headerBottom");
    expect(sent.at(-1)).toEqual({
      path: "pane.setStackHeader",
      input: { paneId: "g2", header: "bottom" },
    });
    run("tab.next");
    expect(sent.at(-1)).toEqual({ path: "pane.activate", input: { paneId: "g3" } });
    inFloat("palette");
    run("pane.splitDown");
    expect(sent.at(-1)).toEqual({
      path: "pane.split",
      input: { paneId: "g2", dir: "vertical" },
    });
  });

  test("with nothing before the palette the commands do nothing", () => {
    inFloat("palette");
    useStore.setState({ lastWorkFocusId: null });
    run("stack.headerLeft");
    run("tab.next");
    run("pane.splitDown");
    expect(sent).toEqual([]);
  });
});

describe("floating.closeAll", () => {
  test("asks the server to close every float pane and delete the unreadable floats", () => {
    run("floating.closeAll");
    expect(sent).toEqual([{ path: "float.closeAll", input: undefined }]);
  });
});

describe("workbench.focusPane brings an inactive tab forward", () => {
  function layoutOfTabs() {
    const pane = (id: string) => ({ id, surfaceId: "a", type: "terminal" });
    useStore.setState({
      activeWorkspaceId: "a",
      panes: [pane("t1"), pane("t2"), pane("solo")] as never,
      surfaces: workspaceSurface("a", {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "stack", tabs: [{ pane: "t1" }, { pane: "t2" }], active: "t1" },
          { type: "stack", tabs: [{ pane: "solo" }], active: "solo" },
        ],
      }),
      focusedPaneId: null,
    });
  }

  // NOTE: The scroll-into-view step looks the pane's host up in the document.
  // Keep the minimal shape other modules read at import time (CodeMirror
  // checks `documentElement.style`), and restore it after each test.
  beforeEach(() => {
    globalThis.document = {
      querySelector: () => null,
      documentElement: { style: {} },
    } as unknown as Document;
  });

  afterEach(restoreDocument);

  test("a pane that is an inactive tab is activated, then focused", () => {
    layoutOfTabs();
    workbench.focusPane("t2");
    expect(sent).toEqual([{ path: "pane.activate", input: { paneId: "t2" } }]);
    expect(useStore.getState().focusedPaneId).toBe("t2");
  });

  test("an already active tab and a lone pane need no activation", () => {
    layoutOfTabs();
    workbench.focusPane("t1");
    workbench.focusPane("solo");
    expect(sent).toEqual([]);
    expect(useStore.getState().focusedPaneId).toBe("solo");
  });
});

describe("rename commands prompt for a name", () => {
  const answerWith = (value: unknown) =>
    spyOn(workbench, "pick").mockImplementation(async (request) => {
      asked.push(request);
      return { key: "text", kind: "name", title: "", score: 1, value, run: () => {} };
    });
  const asked: unknown[] = [];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    asked.length = 0;
  });
  afterEach(() => mock.restore());

  test("workspace.rename sends the typed name", async () => {
    activate("a");
    answerWith("Work");
    run("workspace.rename");
    await settle();
    expect(sent.at(-1)).toEqual({
      path: "workspace.rename",
      input: { workspaceId: "a", name: "Work" },
    });
  });

  test("keeping the suggested default sends a null name, and the prompt suggests the folder", async () => {
    activate("a");
    answerWith(null);
    run("workspace.rename");
    await settle();
    expect(sent.at(-1)?.input).toEqual({ workspaceId: "a", name: null });
    expect(asked[0]).toMatchObject({ kind: "name", options: { default: "a" } });
  });

  test("giving up sends nothing", async () => {
    activate("a");
    spyOn(workbench, "pick").mockResolvedValue(null);
    run("workspace.rename");
    await settle();
    expect(sent).toEqual([]);
  });
});

describe("theme.try previews themes without saving", () => {
  const withThemes = (...names: string[]) =>
    useStore.setState({
      config: {
        keymap: { bindings: {} },
        sections: { ui: { themes: names.map((name) => ({ name })) } },
      },
    } as never);
  const preview = () => useStore.getState().themePreview;

  test("steps through the themes, then back to the configured one", () => {
    withThemes("day", "night");
    const seen: Array<string | null> = [];
    for (let i = 0; i < 3; i++) {
      run("theme.try");
      seen.push(preview());
    }
    expect(seen).toEqual(["day", "night", null]);
  });

  test("changes the stylesheet revision", () => {
    withThemes("day");
    const before = useStore.getState().customCssRev;
    run("theme.try");
    expect(useStore.getState().customCssRev).toBe(before + 1);
  });

  test("sends nothing to the server", () => {
    withThemes("day");
    run("theme.try");
    expect(sent).toEqual([]);
  });

  test("with no themes it stays off", () => {
    withThemes();
    run("theme.try");
    expect(preview()).toBeNull();
  });
});

describe("theme.cycle steps the color mode", () => {
  const withMode = (colorScheme?: string) =>
    useStore.setState({
      config: { keymap: { bindings: {} }, sections: { ui: colorScheme ? { colorScheme } : {} } },
    } as never);
  const lastMode = () => (sent.at(-1)?.input as { mode: string } | undefined)?.mode;

  test.each([
    [undefined, "light"],
    ["system", "light"],
    ["light", "dark"],
    ["dark", "system"],
  ])("from %p it asks for %p", (from, to) => {
    withMode(from);
    run("theme.cycle");
    expect(sent.at(-1)?.path).toBe("ui.setColorScheme");
    expect(lastMode()).toBe(to);
  });

  test.each([
    ["system", "light"],
    ["light", "dark"],
    ["dark", "system"],
  ])("from %p it tells the user the mode is now %p", (from, to) => {
    useNotifications.getState().clear();
    withMode(from);
    run("theme.cycle");
    expect(useNotifications.getState().items.map((item) => item.message)).toEqual([
      `Color scheme: ${to}`,
    ]);
  });
});

describe("stack.toggleSingleTab flips the strip of one-tab groups until reload", () => {
  const withSetting = (showSingleTab: boolean) =>
    useStore.setState({
      config: {
        keymap: { bindings: {} },
        sections: { layout: { stack: { showSingleTab } } },
      },
    } as never);
  const override = () => useStore.getState().showSingleTabOverride;

  test("starts from the configured value and flips it", () => {
    withSetting(false);
    run("stack.toggleSingleTab");
    expect(override()).toBe(true);
    run("stack.toggleSingleTab");
    expect(override()).toBe(false);
  });

  test("flips a configured true to false first", () => {
    withSetting(true);
    run("stack.toggleSingleTab");
    expect(override()).toBe(false);
  });

  test("saves nothing: no request goes to the server", () => {
    withSetting(false);
    run("stack.toggleSingleTab");
    expect(sent).toEqual([]);
  });
});

describe("layout.arrange keeps the layout guide on until it is turned off", () => {
  test("toggles the explicit mode", () => {
    run("layout.arrange");
    expect(useStore.getState().arrangeMode).toBe("explicit");
    run("layout.arrange");
    expect(useStore.getState().arrangeMode).toBe("off");
  });

  test("clears what is maximized when it starts", () => {
    useStore.setState({ maximizedId: "p1" });
    run("layout.arrange");
    expect(useStore.getState().maximizedId).toBeNull();
  });
});
