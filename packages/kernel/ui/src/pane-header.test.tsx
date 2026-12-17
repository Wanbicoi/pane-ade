import { afterEach, describe, expect, test } from "bun:test";
import { emptyPaneDefinition } from "@pane-ade/core";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest, PaneHeaderHook } from "@pane-ade/sdk/client";
import { cleanup, renderHook } from "@testing-library/react";
import { usePaneHeader, usePaneTitle } from "./pane-header.ts";
import { ClientProvider, createTestRuntime } from "./test-support.ts";
import type { Pane } from "./types.ts";

afterEach(cleanup);

const PANE: Pane = {
  id: "p1",
  surfaceId: "w1",
  type: "plain",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

const PLAIN_VIEW = { icon: "monitor", title: () => "derived", View: () => null };

function manifest(headerTitle: string | undefined): ClientManifest {
  const header: PaneHeaderHook = () =>
    headerTitle === undefined ? undefined : { title: headerTitle, actions: [] };
  return {
    id: "titles",
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    panes: { plain: emptyPaneDefinition("plain") },
    views: { plain: PLAIN_VIEW },
    paneHeader: { plain: header },
  };
}

function titleOf(pane: Pane, headerTitle: string | undefined): string {
  const runtime = createTestRuntime([manifest(headerTitle)]);
  const { result } = renderHook(() => usePaneTitle(pane), {
    wrapper: ({ children }) => <ClientProvider runtime={runtime}>{children}</ClientProvider>,
  });
  return result.current;
}

describe("usePaneTitle", () => {
  test("is the pane type's derived title when nothing else names the pane", () => {
    expect(titleOf(PANE, undefined)).toBe("derived");
  });

  test("a header hook's live title wins over the derived title", () => {
    expect(titleOf(PANE, "live")).toBe("live");
  });

  test("the pane's own name wins over a header hook's title", () => {
    expect(titleOf({ ...PANE, title: "mine" }, "live")).toBe("mine");
  });

  test("the header shows the same title as the tab's pane", () => {
    const runtime = createTestRuntime([manifest("live")]);
    const { result } = renderHook(() => usePaneHeader(PANE), {
      wrapper: ({ children }) => <ClientProvider runtime={runtime}>{children}</ClientProvider>,
    });
    expect(result.current.title).toBe("live");
  });

  test("the header carries the first hint a hook sets, for the title's tooltip", () => {
    const hinted: ClientManifest = {
      ...manifest(undefined),
      paneHeader: { plain: () => ({ hint: "what it is for" }) },
    };
    const runtime = createTestRuntime([hinted]);
    const { result } = renderHook(() => usePaneHeader(PANE), {
      wrapper: ({ children }) => <ClientProvider runtime={runtime}>{children}</ClientProvider>,
    });
    expect(result.current.hint).toBe("what it is for");
    expect(result.current.title).toBe("derived");
  });
});
