import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { useNotifications } from "@pane-ade/ui/host";
import { loadClientPanes } from "./panes.ts";

const originalFetch = globalThis.fetch;

beforeEach(() => {
  useNotifications.getState().clear();
  globalThis.fetch = originalFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("loadClientPanes", () => {
  test("reports one boot toast per pane whose bundle fails to import", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        userPanes: [{ id: "broken", slot: null, client: "file:///no-such-pane-bundle.js" }],
      }),
    })) as unknown as typeof fetch;

    const result = await loadClientPanes();

    expect(result.manifests).toEqual([]);
    const item = useNotifications.getState().items[0];
    expect(item?.message).toBe("failed to load in the browser");
    expect(item?.details).toContain("failed to load in the browser:");
    expect(item?.key).toBe("pane.broken");
    log.mockRestore();
  });
});
