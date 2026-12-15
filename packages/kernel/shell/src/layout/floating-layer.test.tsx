import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, type Pane } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, type Surface } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { z } from "zod";
import { FloatingLayer } from "./FloatingLayer.tsx";

afterEach(cleanup);

const pane = (id: string, surfaceId: string): Pane => ({
  id,
  surfaceId,
  type: "probe",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
});

const manifest: ClientManifest = {
  id: "probe",
  version: "0.0.0",
  contract: CONTRACT_VERSION,
  panes: { probe: { type: "probe", defaultConfig: {}, configSchema: z.object({}) } },
  views: { probe: { icon: "message-square", title: () => "probe", View: () => null } },
};

const float = (id: string, z: number, tabs: string[] | null, dx = 0): Surface => ({
  id,
  kind: "float",
  root: tabs && {
    type: "stack",
    tabs: tabs.map((name) => ({ pane: name })),
    active: tabs[0] ?? "",
  },
  dx,
  dy: 5,
  width: 400,
  height: 300,
  z,
});

function setup(surfaces: Surface[], mutate?: (path: string, input: unknown) => unknown) {
  const trpc = fakeTrpc({ mutate });
  const runtime = createTestRuntime([manifest], { trpc: trpc.client });
  seedClientState({
    surfaces: Object.fromEntries(surfaces.map((surface) => [surface.id, surface])),
    surfacePanes: surfaces.flatMap((surface) =>
      surface.kind === "float" && surface.root?.type === "stack"
        ? surface.root.tabs.flatMap((tab) => ("pane" in tab ? [pane(tab.pane, surface.id)] : []))
        : [],
    ),
  });
  const view = render(
    <ClientProvider runtime={runtime}>
      <FloatingLayer />
    </ClientProvider>,
  );
  const windowOf = (id: string) =>
    view.container.querySelector<HTMLElement>(`[data-float-surface="${id}"]`);
  const part = (id: string, slot: string) =>
    windowOf(id)?.querySelector<HTMLElement>(`[data-pane-ade-slot="${slot}"]`) ?? null;
  return { trpc, windowOf, part, container: view.container };
}

describe("the floating layer", () => {
  test("draws one window per float, back to front, placed by CSS variables", () => {
    const { container, windowOf } = setup([float("f_b", 2, ["b1"]), float("f_a", 1, ["a1"], 30)]);
    const windows = [...container.querySelectorAll("[data-float-surface]")];
    expect(windows.map((el) => el.getAttribute("data-float-surface"))).toEqual(["f_a", "f_b"]);
    const style = windowOf("f_a")?.style;
    expect(style?.getPropertyValue("--pane-ade-float-w")).toBe("400px");
    expect(style?.getPropertyValue("--pane-ade-float-h")).toBe("300px");
    expect(style?.getPropertyValue("--pane-ade-float-dx")).toBe("30px");
    expect(style?.getPropertyValue("--pane-ade-float-dy")).toBe("5px");
    expect(style?.getPropertyValue("--pane-ade-float-z")).toBe("1");
  });

  test("each window holds a stack of its own tree, a handle and a resize grip", () => {
    const { windowOf, part } = setup([float("f_a", 1, ["a1", "a2"])]);
    expect(windowOf("f_a")?.querySelectorAll('[data-pane-ade-slot="stack-tab"]').length).toBe(2);
    expect(part("f_a", "floating-window-handle")).not.toBeNull();
    expect(part("f_a", "floating-window-resize")).not.toBeNull();
  });

  test("a float with no tree draws no window", () => {
    const { container } = setup([float("f_a", 1, null)]);
    expect(container.querySelector("[data-float-surface]")).toBeNull();
  });

  test("a press in a window below the top raises it; the top one asks for nothing", () => {
    const { trpc, windowOf } = setup([float("f_a", 1, ["a1"]), float("f_b", 2, ["b1"])]);
    const below = windowOf("f_a");
    const top = windowOf("f_b");
    if (!below || !top) throw new Error("no windows");
    fireEvent.pointerDown(top, { button: 0 });
    expect(trpc.sent).toEqual([]);
    fireEvent.pointerDown(below, { button: 0 });
    expect(trpc.sent).toEqual([{ path: "float.raise", input: { surfaceId: "f_a" } }]);
  });

  test("dragging the handle follows the pointer on the element and saves once on release", () => {
    const { trpc, windowOf, part } = setup([float("f_a", 1, ["a1"])]);
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 90, pointerId: 1 });
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("30px");
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dy")).toBe("-5px");
    expect(trpc.mutations).toEqual([]);
    fireEvent.pointerUp(window, { clientX: 130, clientY: 90, pointerId: 1 });
    expect(trpc.mutations).toEqual([
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 30, dy: -5, width: 400, height: 300 },
      },
    ]);
  });

  test("dragging the empty part of a tab strip carries the window; a tab keeps its own press", () => {
    const { trpc, part } = setup([float("f_a", 1, ["a1", "a2"])]);
    const strip = part("f_a", "stack-tabs");
    const tab = part("f_a", "stack-tab");
    if (!strip || !tab) throw new Error("no strip");
    fireEvent.pointerDown(tab, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 50, clientY: 10, pointerId: 1 });
    expect(trpc.mutations.filter((call) => call.path === "float.setGeometry")).toEqual([]);
    fireEvent.pointerDown(strip, { button: 0, clientX: 10, clientY: 10, pointerId: 2 });
    fireEvent.pointerMove(window, { clientX: 50, clientY: 20, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 50, clientY: 20, pointerId: 2 });
    expect(trpc.mutations.filter((call) => call.path === "float.setGeometry")).toEqual([
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 40, dy: 15, width: 400, height: 300 },
      },
    ]);
  });

  test("the grip resizes and saves the size with the center the corner needs", () => {
    const { trpc, part } = setup([float("f_a", 1, ["a1"])]);
    const grip = part("f_a", "floating-window-resize");
    if (!grip) throw new Error("no grip");
    fireEvent.pointerDown(grip, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 40, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 40, pointerId: 1 });
    expect(trpc.mutations).toEqual([
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 50, dy: 25, width: 500, height: 340 },
      },
    ]);
  });

  test("the placement the server clamped wins over the one the drag drew", async () => {
    const clamped = { ...float("f_a", 1, ["a1"]), dx: 10, dy: 5 };
    const { windowOf, part } = setup([float("f_a", 1, ["a1"])], () => clamped);
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 100, pointerId: 1 });
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("30px");
    fireEvent.pointerUp(window, { clientX: 130, clientY: 100, pointerId: 1 });
    await waitFor(() =>
      expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("10px"),
    );
  });

  test("a press with no movement saves nothing", () => {
    const { trpc, part } = setup([float("f_a", 1, ["a1"])]);
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    fireEvent.pointerDown(handle, { button: 0, clientX: 5, clientY: 5, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 5, clientY: 5, pointerId: 1 });
    expect(trpc.mutations).toEqual([]);
  });

  test("a cancelled gesture puts the window back and saves nothing", () => {
    const { trpc, windowOf, part } = setup([float("f_a", 1, ["a1"])]);
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 160, clientY: 100, pointerId: 1 });
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("60px");
    fireEvent.pointerCancel(window, { pointerId: 1 });
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("0px");
    expect(trpc.mutations).toEqual([]);
  });

  test("an answer to an earlier save does not overwrite a newer gesture", async () => {
    const answers: Array<(value: unknown) => void> = [];
    const { windowOf, part } = setup(
      [float("f_a", 1, ["a1"])],
      () => new Promise((resolve) => answers.push(resolve)),
    );
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 130, clientY: 100, pointerId: 1 });
    await waitFor(() => expect(answers).toHaveLength(1));
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100, pointerId: 2 });
    fireEvent.pointerMove(window, { clientX: 150, clientY: 100, pointerId: 2 });
    answers[0]?.({ ...float("f_a", 1, ["a1"]), dx: 10 });
    await Bun.sleep(10);
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("80px");
  });

  test("the handle is a named control that arrow keys move by 8 px, or 32 with Shift", () => {
    const { trpc, windowOf, part } = setup([float("f_a", 1, ["a1"])]);
    const handle = part("f_a", "floating-window-handle");
    if (!handle) throw new Error("no handle");
    expect(handle.getAttribute("role")).toBe("button");
    expect(handle.getAttribute("aria-label")).toBe("Move floating window");
    expect(handle.tabIndex).toBe(0);
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    fireEvent.keyDown(handle, { key: "ArrowDown", shiftKey: true });
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dx")).toBe("8px");
    expect(windowOf("f_a")?.style.getPropertyValue("--pane-ade-float-dy")).toBe("37px");
    expect(trpc.mutations).toEqual([
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 8, dy: 5, width: 400, height: 300 },
      },
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 8, dy: 37, width: 400, height: 300 },
      },
    ]);
    fireEvent.keyDown(handle, { key: "Tab" });
    expect(trpc.mutations).toHaveLength(2);
  });

  test("the grip is a named control that arrow keys resize, the top-left corner holding", () => {
    const { trpc, part } = setup([float("f_a", 1, ["a1"])]);
    const grip = part("f_a", "floating-window-resize");
    if (!grip) throw new Error("no grip");
    expect(grip.getAttribute("role")).toBe("button");
    expect(grip.getAttribute("aria-label")).toBe("Resize floating window");
    expect(grip.tabIndex).toBe(0);
    fireEvent.keyDown(grip, { key: "ArrowRight", shiftKey: true });
    expect(trpc.mutations).toEqual([
      {
        path: "float.setGeometry",
        input: { surfaceId: "f_a", dx: 16, dy: 5, width: 432, height: 300 },
      },
    ]);
  });

  test("a key step is clamped, so a window at its minimum size shrinks no further", () => {
    const small = { ...float("f_a", 1, ["a1"]), width: 240, height: 160 };
    const { trpc, part } = setup([small]);
    const grip = part("f_a", "floating-window-resize");
    if (!grip) throw new Error("no grip");
    fireEvent.keyDown(grip, { key: "ArrowLeft" });
    expect(trpc.mutations).toEqual([]);
  });
});

describe("the pane header of a window", () => {
  const moveToFloat = (container: HTMLElement) =>
    container.querySelectorAll('[aria-label="Move to floating window"]');

  test("offers to move a pane to a floating window only when the float holds more than it", () => {
    const alone = setup([float("f_a", 1, ["a1"])]);
    expect(moveToFloat(alone.container)).toHaveLength(0);
    cleanup();
    const shared = setup([float("f_b", 1, ["b1", "b2"])]);
    expect(moveToFloat(shared.container).length).toBeGreaterThan(0);
  });
});

describe("the saved split sizes of a window", () => {
  const KEY = "react-resizable-panels:pane-ade-float-";

  afterEach(() => localStorage.clear());

  test("go when the window leaves the store, and the other windows keep theirs", async () => {
    localStorage.setItem(`${KEY}f_a-0`, "{}");
    localStorage.setItem(`${KEY}f_a`, "{}");
    localStorage.setItem(`${KEY}f_ab`, "{}");
    localStorage.setItem(`${KEY}f_b-1`, "{}");
    localStorage.setItem("react-resizable-panels:pane-ade-root", "{}");
    setup([float("f_a", 1, ["a1"]), float("f_b", 2, ["b1"])]);
    expect(localStorage.length).toBe(5);
    act(() => {
      seedClientState({ surfaces: { f_b: float("f_b", 2, ["b1"]) } });
    });
    await waitFor(() => expect(localStorage.getItem(`${KEY}f_a-0`)).toBeNull());
    expect(localStorage.getItem(`${KEY}f_a`)).toBeNull();
    expect(localStorage.getItem(`${KEY}f_ab`)).not.toBeNull();
    expect(localStorage.getItem(`${KEY}f_b-1`)).not.toBeNull();
    expect(localStorage.getItem("react-resizable-panels:pane-ade-root")).not.toBeNull();
  });
});
