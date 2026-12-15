import { describe, expect, mock, test } from "bun:test";

const ran: [string, Record<string, unknown> | undefined][] = [];
mock.module("./workbench.ts", () => ({
  runCommand: (id: string, args?: Record<string, unknown>) => ran.push([id, args]),
}));

let activation = "click";
mock.module("./find-links.ts", () => ({ linkActivation: () => activation }));

const { activateLink, isActivateGesture, isLinkArmed } = await import("./activate-link.ts");

const plain = { metaKey: false, ctrlKey: false, button: 0 };

describe("isActivateGesture", () => {
  const ctrl = { ...plain, ctrlKey: true };
  const shift = { ...plain, shiftKey: true };

  test("click opens on a plain click only", () => {
    activation = "click";
    expect(isActivateGesture(plain)).toBe(true);
    expect(isActivateGesture(ctrl)).toBe(false);
    expect(isActivateGesture(shift)).toBe(false);
  });

  test("ctrl-click opens on Ctrl or Cmd only", () => {
    activation = "ctrl-click";
    expect(isActivateGesture(ctrl)).toBe(true);
    expect(isActivateGesture({ ...plain, metaKey: true })).toBe(true);
    expect(isActivateGesture(plain)).toBe(false);
    expect(isActivateGesture({ ...ctrl, shiftKey: true })).toBe(false);
  });

  test("shift-click opens on Shift only", () => {
    activation = "shift-click";
    expect(isActivateGesture(shift)).toBe(true);
    expect(isActivateGesture(plain)).toBe(false);
    expect(isActivateGesture({ ...shift, ctrlKey: true })).toBe(false);
  });

  test("ignores other buttons", () => {
    activation = "click";
    expect(isActivateGesture({ ...plain, button: 2 })).toBe(false);
  });
});

describe("isLinkArmed", () => {
  test("is always armed for click, and for the modifier otherwise", () => {
    activation = "click";
    expect(isLinkArmed(plain)).toBe(true);
    activation = "ctrl-click";
    expect(isLinkArmed(plain)).toBe(false);
    expect(isLinkArmed({ ...plain, ctrlKey: true })).toBe(true);
  });
});

describe("activateLink", () => {
  const link = {
    from: 0,
    to: 4,
    text: "PROJ",
    command: "search.open",
    placement: "split" as const,
    args: { query: "PROJ" },
  };

  test("runs the command with the pattern's args and the click context", () => {
    ran.length = 0;
    activateLink(link, { sourcePaneId: "p1", sourcePath: "/w/a.ts", workspaceId: "w1" });
    expect(ran).toEqual([
      [
        "search.open",
        {
          sourcePaneId: "p1",
          placement: "split",
          sourcePath: "/w/a.ts",
          workspaceId: "w1",
          query: "PROJ",
        },
      ],
    ]);
  });

  test("leaves out context a pane does not have, and the pattern's args win", () => {
    ran.length = 0;
    activateLink({ ...link, args: { sourcePaneId: "mine" } }, { sourcePaneId: "p1" });
    expect(ran).toEqual([["search.open", { sourcePaneId: "mine", placement: "split" }]]);
  });

  test("passes the pattern's placement to the command", () => {
    ran.length = 0;
    activateLink({ ...link, placement: "tab" }, { sourcePaneId: "p1" });
    expect(ran).toEqual([["search.open", { sourcePaneId: "p1", placement: "tab", query: "PROJ" }]]);
  });
});
