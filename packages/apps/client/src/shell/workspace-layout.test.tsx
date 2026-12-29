import { beforeAll, describe, expect, test } from "bun:test";
import { WorkspaceLayout } from "@pane-ade/shell";
import { stackOf } from "@pane-ade/ui/host";
import { renderToStaticMarkup } from "react-dom/server";
import { withClient } from "../../css-hooks/shell.tsx";
import { boot, pane, seed, type World } from "../../css-hooks/world.ts";

const VOID = new Set(["input", "img", "br", "hr", "meta", "link"]);

// The raw attributes of every element still open at `index`, outermost first.
function openAttrsAt(html: string, index: number): string[] {
  const stack: string[] = [];
  for (const match of html.slice(0, index).matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const [whole, closing, tag = "", attrs = ""] = match;
    if (VOID.has(tag) || whole.endsWith("/>")) continue;
    if (closing) stack.pop();
    else stack.push(attrs);
  }
  return stack;
}

function ancestorSlots(html: string, slot: string): string[] {
  const at = html.indexOf(`data-pane-ade-slot="${slot}"`);
  if (at < 0) throw new Error(`no ${slot} in the markup`);
  return openAttrsAt(html, at).flatMap((attrs) => {
    const name = /data-pane-ade-slot="([^"]+)"/.exec(attrs)?.[1];
    return name === undefined ? [] : [name];
  });
}

function render(world: World): string {
  seed(world);
  return renderToStaticMarkup(withClient(<WorkspaceLayout root={world.layout} />));
}

const dockedLeft: World = {
  panes: [pane("a", "workspaces")],
  layout: stackOf("a"),
  surfacePanes: [pane("d1", "workspaces")],
  dock: [
    { side: "left", root: stackOf("d1") },
    { side: "top", root: null },
    { side: "bottom", root: null },
    { side: "right", root: null },
  ],
};

const dragging = { sourceId: "a", target: null } as const;

beforeAll(() => boot());

describe("WorkspaceLayout while a pane is dragged", () => {
  test("keeps the workspace under the same ancestors, so it is not remounted mid-drag", () => {
    const idle = ancestorSlots(render(dockedLeft), "layout-center");
    const during = ancestorSlots(render({ ...dockedLeft, paneDrag: dragging }), "layout-center");
    expect(during).toEqual(idle);
  });

  test("does the same when the dock holds no pane at all", () => {
    const empty: World = {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      dock: [],
    };
    const idle = ancestorSlots(render(empty), "layout-center");
    const during = ancestorSlots(render({ ...empty, paneDrag: dragging }), "layout-center");
    expect(during).toEqual(idle);
  });

  test("offers a drop target on every side only while dragging", () => {
    const idle = render(dockedLeft);
    const during = render({ ...dockedLeft, paneDrag: dragging });
    expect(idle).not.toContain('data-pane-ade-slot="dock-drop"');
    const sides = [...during.matchAll(/data-pane-ade-slot="dock-drop"[^>]*data-side="(\w+)"/g)].map(
      (match) => match[1],
    );
    expect(sides.sort()).toEqual(["bottom", "right", "top"]);
  });
});

describe("an empty workspace layout", () => {
  const empty: World = {
    panes: [],
    layout: null,
    surfacePanes: [pane("d1", "workspaces")],
    dock: [{ side: "left", root: stackOf("d1") }],
  };

  test("is a drop target only while a pane is dragged", () => {
    expect(render(empty)).not.toContain("data-workspace-drop");
    const html = render({ ...empty, paneDrag: { sourceId: "d1", target: null } });
    expect(html).toMatch(/data-pane-ade-slot="layout-empty"[^>]*data-workspace-drop="[^"]+"/);
  });
});

describe("a workspace whose stored layout cannot be read", () => {
  const corrupt: World = {
    panes: [pane("a", "workspaces")],
    layout: null,
    dock: [],
    layoutError: {
      surfaceId: "w1",
      message: "layout for workspace w1 is unreadable: bad json; reset the layout to recover",
    },
  };

  test("shows the server's message instead of a silent empty workspace", () => {
    const html = render(corrupt);
    expect(html).toContain('data-pane-ade-slot="layout-error"');
    expect(html).toContain("layout for workspace w1 is unreadable");
    expect(html).toContain('role="alert"');
    // NOTE: No "add a pane" hint: a pane cannot be added until the row is reset.
    expect(html).not.toContain('data-pane-ade-slot="layout-empty"');
  });

  test("offers the reset that recovers it", () => {
    expect(render(corrupt)).toContain(">Reset layout</button>");
  });

  test("shows no banner for a valid layout", () => {
    expect(render({ ...corrupt, layoutError: null })).not.toContain(
      'data-pane-ade-slot="layout-error"',
    );
  });
});

/** The panes the markup hosts, in document order. */
function paneOrder(html: string): string[] {
  return [...html.matchAll(/data-pane-host="([^"]+)"/g)].map((match) => match[1] ?? "");
}

describe("split panels", () => {
  test("render their panes in order, and in the same order again on a re-render", () => {
    const world: World = {
      panes: [pane("a", "workspaces"), pane("b", "workspaces"), pane("c", "workspaces")],
      layout: {
        type: "split",
        dir: "horizontal",
        children: [stackOf("a"), stackOf("b"), stackOf("c")],
      },
      dock: [],
    };
    expect(paneOrder(render(world))).toEqual(["a", "b", "c"]);
    expect(paneOrder(render(world))).toEqual(["a", "b", "c"]);
  });
});

describe("the dock resize handle", () => {
  test("is a focusable separator with a value, bounds and an orientation", () => {
    const html = render(dockedLeft);
    const handle = /<hr[^>]*data-pane-ade-slot="dock-resize"[^>]*>/.exec(html)?.[0] ?? "";
    expect(handle).toContain('tabindex="0"');
    expect(handle).toContain('aria-orientation="vertical"');
    expect(handle).toContain('aria-valuemin="80"');
    expect(handle).toContain('aria-valuemax="1200"');
    expect(handle).toContain('aria-valuenow="260"');
    expect(handle).toContain('aria-label="Resize the left dock"');
  });

  test("is horizontal on a top or bottom side", () => {
    const world: World = {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      surfacePanes: [pane("d1", "workspaces")],
      dock: [
        { side: "top", root: stackOf("d1") },
        { side: "left", root: null },
        { side: "bottom", root: null },
        { side: "right", root: null },
      ],
    };
    expect(render(world)).toContain('aria-orientation="horizontal"');
  });
});

describe("pane host actions", () => {
  test("icon-only buttons expose an accessible name", () => {
    const html = render(dockedLeft);
    expect(html).toContain('aria-label="Maximize pane"');
    expect(html).toContain('aria-label="Split down"');
    expect(html).toContain('aria-label="Split right"');
    expect(html).toContain('aria-label="Close workspaces"');
  });
});

describe("maximize", () => {
  const tabbed: World = {
    panes: [pane("a", "workspaces"), pane("b", "workspaces")],
    layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" },
  };

  test("the tab strip holds one maximize button, and the dock is marked while a pane is maximized", () => {
    const idle = render(tabbed);
    expect(idle).toContain('data-pane-ade-slot="stack-maximize"');
    expect(idle).not.toContain('data-maximized="true"');

    const maximized = render({ ...tabbed, maximized: "a" });
    expect(maximized).toContain('data-pane-ade-slot="dock" data-maximized="true"');
    expect(maximized).toContain('aria-label="Restore tab"');
  });

  test("a maximized pane tab lifts its whole stack, so the strip keeps its restore button", () => {
    const stackMarked = /data-pane-ade-slot="stack"[^>]*data-maximized="true"/;
    expect(render({ ...tabbed, maximized: "a" })).toMatch(stackMarked);
    expect(render(tabbed)).not.toMatch(stackMarked);
  });

  test("a lone pane with no strip lifts its own host", () => {
    const lone: World = { panes: [pane("a", "workspaces")], layout: stackOf("a"), maximized: "a" };
    expect(render(lone)).not.toMatch(/data-pane-ade-slot="stack"[^>]*data-maximized="true"/);
  });
});

describe("the tab strip", () => {
  const tabs = (html: string) => [...html.matchAll(/data-pane-ade-slot="stack-tab"/g)].length;
  const strips = (html: string) => [...html.matchAll(/data-pane-ade-slot="stack-tabs"/g)].length;
  const barConfig = { left: [], center: [], right: [] };
  const showSingle = { layout: { stack: { showSingleTab: true } } };

  const lone: World = {
    panes: [pane("a", "workspaces")],
    layout: stackOf("a"),
    dock: [],
  };

  test("the strip holds one group close button after maximize, and each tab its own close button", () => {
    const html = render({
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" },
      dock: [],
    });
    expect([...html.matchAll(/data-pane-ade-slot="stack-close"/g)]).toHaveLength(1);
    expect([...html.matchAll(/data-pane-ade-slot="stack-tab-close"/g)]).toHaveLength(2);
    expect(html.indexOf('data-pane-ade-slot="stack-close"')).toBeGreaterThan(
      html.indexOf('data-pane-ade-slot="stack-maximize"'),
    );
  });

  test("the strip's maximize and close buttons sit outside the scrolling tab list", () => {
    const html = render({
      panes: [pane("a", "workspaces"), pane("b", "workspaces"), pane("c", "workspaces")],
      layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }, { pane: "c" }], active: "a" },
      dock: [],
    });
    for (const slot of ["stack-maximize", "stack-close"]) {
      const at = html.indexOf(`data-pane-ade-slot="${slot}"`);
      expect(at).toBeGreaterThan(-1);
      expect(openAttrsAt(html, at).some((attrs) => attrs.includes('role="tablist"'))).toBe(false);
    }
  });

  test("a vertical strip labels its maximize and close buttons, a top strip shows icons only", () => {
    const tabsOf = [{ pane: "a" }, { pane: "b" }];
    const vertical = render({
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: tabsOf, active: "a", header: "left" },
      dock: [],
    });
    expect(vertical).toContain('data-header="left"');
    expect(vertical).toContain(">Maximize</");
    expect(vertical).toContain(">Close</");

    const top = render({
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: tabsOf, active: "a" },
      dock: [],
    });
    expect(top).not.toContain(">Maximize</");
    expect(top).not.toContain(">Close</");
  });

  test("the strip's close button closes an active layout tab too", () => {
    const html = render({
      panes: [pane("a", "workspaces"), pane("b", "workspaces"), pane("c", "workspaces")],
      layout: {
        type: "stack",
        tabs: [
          { pane: "a" },
          {
            id: "t",
            layout: {
              type: "split",
              dir: "horizontal",
              children: [stackOf("b"), stackOf("c")],
            },
          },
        ],
        active: "t",
      },
      dock: [],
    });
    expect([...html.matchAll(/data-pane-ade-slot="stack-close"/g)]).toHaveLength(1);
  });

  test("the strip's close button is hidden when the group holds no closable pane", () => {
    const html = render({
      panes: [pane("b", "bar"), pane("c", "bar")],
      layout: {
        type: "stack",
        tabs: [
          { id: "t1", layout: stackOf("b") },
          { id: "t2", layout: stackOf("c") },
        ],
        active: "t1",
      },
      dock: [],
    });
    expect(strips(html)).toBe(1);
    expect(html).not.toContain('data-pane-ade-slot="stack-close"');
    expect(html).not.toContain('data-pane-ade-slot="stack-tab-close"');
  });

  test("the strip's close button shows while any tab of the group has a closable pane", () => {
    const html = render({
      panes: [pane("a", "workspaces"), pane("b", "bar")],
      layout: {
        type: "stack",
        tabs: [{ pane: "a" }, { id: "t", layout: stackOf("b") }],
        active: "t",
      },
      dock: [],
    });
    expect([...html.matchAll(/data-pane-ade-slot="stack-close"/g)]).toHaveLength(1);
    // Only the pane tab can close; the layout tab holds an unclosable bar pane, so its x is hidden.
    expect([...html.matchAll(/data-pane-ade-slot="stack-tab-close"/g)]).toHaveLength(1);
  });

  const beside: World = {
    panes: [pane("a", "workspaces"), pane("b", "workspaces")],
    layout: {
      type: "split",
      dir: "horizontal",
      children: [stackOf("a"), stackOf("b")],
    },
    dock: [],
  };

  test("a stack with one pane has no strip by default", () => {
    expect(strips(render(lone))).toBe(0);
    expect(strips(render(beside))).toBe(0);
  });

  test("a lone pane has no strip even when layout.stack.showSingleTab is on", () => {
    expect(strips(render({ ...lone, sections: showSingle }))).toBe(0);
  });

  test("one-tab stacks in a split show their strip when layout.stack.showSingleTab is on", () => {
    const html = render({ ...beside, sections: showSingle });
    expect(strips(html)).toBe(2);
    expect(tabs(html)).toBe(2);
    expect(html).toContain('aria-selected="true"');
  });

  test("the strip of a split layout's tab group shows with the setting, and not without it", () => {
    const grouped: World = {
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: {
        type: "stack",
        tabs: [
          {
            id: "tabs_g",
            layout: { type: "split", dir: "horizontal", children: [stackOf("a"), stackOf("b")] },
          },
        ],
        active: "tabs_g",
      },
      dock: [],
    };
    expect(strips(render(grouped))).toBe(0);
    // the group's own strip, and one for each of the two stacks in its split
    expect(strips(render({ ...grouped, sections: showSingle }))).toBe(3);
  });

  test("the runtime override replaces the configured value until reload", () => {
    expect(strips(render({ ...beside, showSingleTabOverride: true }))).toBe(2);
    expect(strips(render({ ...beside, sections: showSingle, showSingleTabOverride: false }))).toBe(
      0,
    );
  });

  test("a stack with several panes always shows one tab per pane, setting or not", () => {
    const world: World = {
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" },
      dock: [],
    };
    expect(tabs(render(world))).toBe(2);
    expect(tabs(render({ ...world, sections: showSingle }))).toBe(2);
  });

  const docked: World = {
    panes: [pane("a", "workspaces")],
    layout: stackOf("a"),
    surfacePanes: [pane("d1", "workspaces"), pane("d2", "workspaces")],
    dock: [
      {
        side: "left",
        root: { type: "stack", tabs: [{ pane: "d1" }, { pane: "d2" }], active: "d1" },
      },
      { side: "top", root: null },
      { side: "bottom", root: null },
      { side: "right", root: null },
    ],
  };

  test("dock stacks follow the same rule", () => {
    const sideBySide: World = {
      ...docked,
      dock: [
        {
          side: "left",
          root: {
            type: "split",
            dir: "vertical",
            children: [stackOf("d1"), stackOf("d2")],
          },
        },
        { side: "top", root: null },
        { side: "bottom", root: null },
        { side: "right", root: null },
      ],
    };
    expect(strips(render(sideBySide))).toBe(0);
    const withSetting = render({ ...sideBySide, sections: showSingle });
    expect(strips(withSetting)).toBe(2);
    expect(tabs(withSetting)).toBe(2);
  });

  test("a headerless pane, the bar, never gets a strip, even with the setting on", () => {
    const world: World = {
      panes: [pane("a", "workspaces")],
      layout: stackOf("a"),
      surfacePanes: [pane("bar1", "bar", barConfig)],
      dock: [
        { side: "top", root: stackOf("bar1") },
        { side: "left", root: null },
        { side: "bottom", root: null },
        { side: "right", root: null },
      ],
      sections: showSingle,
    };
    const html = render(world);
    expect(strips(html)).toBe(0);
    expect(html).toContain('data-pane-ade-slot="topbar"');
  });

  test("tabs use roving focus and the active tab controls its panel", () => {
    const world: World = {
      panes: [pane("a", "workspaces"), pane("b", "workspaces")],
      layout: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "b" },
      dock: [],
    };
    const html = render(world);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('id="pane-tab-a"');
    expect(html).toContain('id="pane-tab-b"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-controls="pane-panel-b"');
    expect(html).not.toContain('aria-controls="pane-panel-a"');
    expect(html).toContain('id="pane-panel-b"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('aria-labelledby="pane-tab-b"');
  });
});
