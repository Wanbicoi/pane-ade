import { describe, expect, test } from "bun:test";
import { panelGrow, saveSiblingSizes } from "./arrange-sizes.ts";

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

// A mounted split: one panel per share, as the panel library lays them out
function split(path: string, shares: number[]): HTMLElement {
  const host = document.createElement("div");
  for (const [index, share] of shares.entries()) {
    const panel = document.createElement("div");
    panel.dataset.panelId = `${path}-${index}`;
    panel.style.flexGrow = String(share);
    host.append(panel);
    // a panel nested below must not count as a child of the split
    const nested = document.createElement("div");
    nested.dataset.panelId = `${path}-${index}-0`;
    nested.style.flexGrow = "99";
    host.append(nested);
  }
  return host;
}

describe("saveSiblingSizes", () => {
  test("the new group takes half of its neighbour's share, saved under the ids the split will have", () => {
    const storage = memory();
    saveSiblingSizes({ path: "root", index: 1, neighbour: 0 }, storage, split("root", [60, 40]));
    const saved = JSON.parse(storage.getItem("react-resizable-panels:pane-ade-root") ?? "{}");
    expect(saved["root-0,root-1,root-2"]).toEqual({ expandToSizes: {}, layout: [30, 30, 40] });
  });

  test("a split that is not mounted saves nothing", () => {
    const storage = memory();
    saveSiblingSizes(
      { path: "gone", index: 1, neighbour: 0 },
      storage,
      document.createElement("div"),
    );
    expect(storage.length).toBe(0);
  });

  test("shares already saved for other panel sets stay", () => {
    const storage = memory();
    storage.setItem(
      "react-resizable-panels:pane-ade-root",
      JSON.stringify({ "root-0,root-1": { layout: [50, 50] } }),
    );
    saveSiblingSizes({ path: "root", index: 0, neighbour: 0 }, storage, split("root", [50, 50]));
    const saved = JSON.parse(storage.getItem("react-resizable-panels:pane-ade-root") ?? "{}");
    expect(Object.keys(saved).sort()).toEqual(["root-0,root-1", "root-0,root-1,root-2"]);
  });
});

describe("panelGrow", () => {
  test("reads the share a panel has, and 1 for one that is not mounted", () => {
    const host = split("root", [3, 1]);
    expect(panelGrow("root-0", host)).toBe(3);
    expect(panelGrow("root-9", host)).toBe(1);
  });
});
