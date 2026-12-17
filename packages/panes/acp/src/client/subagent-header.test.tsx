import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/ui";
import { cleanup, renderHook } from "@testing-library/react";
import type { AcpSubagent } from "../shared/index.ts";
import { useAcpState } from "./state.ts";
import { useSubagentHeader } from "./subagent-header.ts";

const reset = (): void =>
  useAcpState.setState({ panes: {}, drafts: {}, subagents: {}, subagentEntries: {} });

beforeEach(reset);
afterEach(() => {
  cleanup();
  reset();
});

const subagent = (description: string | undefined): AcpSubagent => ({
  sessionId: "child-1",
  parentSessionId: "s1",
  title: "Find callers",
  ...(description === undefined ? {} : { description }),
  state: "running",
  cancellable: false,
  cwd: "/work/app",
  configOptions: [],
});

const viewer: Pane = {
  id: "v1",
  surfaceId: "w1",
  type: "subagent",
  config: { parentPane: "chat", sessionId: "child-1" },
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

describe("the subagent viewer's header", () => {
  test("a subagent's description is the tooltip of its title", () => {
    useAcpState.getState().setSubagents("chat", [subagent("Searches the repo for callers.")]);
    const { result } = renderHook(() => useSubagentHeader(viewer));
    expect(result.current).toEqual({ hint: "Searches the repo for callers." });
  });

  test("a subagent without a description adds nothing", () => {
    useAcpState.getState().setSubagents("chat", [subagent(undefined)]);
    const { result } = renderHook(() => useSubagentHeader(viewer));
    expect(result.current).toBeUndefined();
  });

  test("a pane of another type adds nothing", () => {
    useAcpState.getState().setSubagents("chat", [subagent("A task.")]);
    const { result } = renderHook(() => useSubagentHeader({ ...viewer, type: "acp" }));
    expect(result.current).toBeUndefined();
  });
});
