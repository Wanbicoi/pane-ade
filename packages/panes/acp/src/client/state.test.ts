import { afterEach, describe, expect, test } from "bun:test";
import { seedStore } from "@pane-ade/ui";
import type { AcpEntry, AcpStatus } from "../shared/index.ts";
import { useAcpState } from "./state.ts";
import { acpViewState } from "./view-state.ts";

afterEach(() => seedStore(useAcpState, { panes: {}, drafts: {} }));

const ready: AcpStatus = { state: "ready", resumed: false };
const message = (id: string, text: string): AcpEntry => ({
  kind: "message",
  id,
  role: "agent",
  text,
});

describe("acp client draft", () => {
  test("an unsent message is kept per pane and dropped when it is empty", () => {
    const store = useAcpState.getState();
    store.setDraft("p1", { text: "half a thought", mentions: [], images: [] });
    expect(useAcpState.getState().drafts.p1?.text).toBe("half a thought");
    expect(useAcpState.getState().drafts.p2).toBeUndefined();
    store.setDraft("p1", { text: "", mentions: [], images: [] });
    expect(useAcpState.getState().drafts).toEqual({});
  });

  test("a new session keeps the draft and forgetting the pane drops it", () => {
    const store = useAcpState.getState();
    store.setDraft("p1", { text: "later", mentions: [], images: [] });
    store.beginRestart("p1");
    expect(useAcpState.getState().drafts.p1?.text).toBe("later");
    store.forget("p1");
    expect(useAcpState.getState().drafts.p1).toBeUndefined();
  });
});

describe("acp client state", () => {
  test("an entry with a known id replaces that row and keeps its place", () => {
    const store = useAcpState.getState();
    store.upsertEntry("p1", message("a", "one"));
    store.upsertEntry("p1", message("b", "two"));
    store.upsertEntry("p1", message("a", "one more"));
    expect(useAcpState.getState().panes.p1?.entries).toEqual([
      message("a", "one more"),
      message("b", "two"),
    ]);
  });

  test("setEntries replaces the transcript and keeps the status", () => {
    const store = useAcpState.getState();
    store.setStatus("p1", ready);
    store.upsertEntry("p1", message("a", "one"));
    store.setEntries("p1", []);
    expect(useAcpState.getState().panes.p1).toEqual({
      status: ready,
      entries: [],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      error: null,
    });
  });

  test("a pushed context usage is kept", () => {
    useAcpState.getState().setUsage("p1", { used: 10, size: 100 });
    expect(useAcpState.getState().panes.p1?.usage).toEqual({ used: 10, size: 100 });
  });

  test("a snapshot brings the context usage with it", () => {
    useAcpState.getState().setSnapshot("p1", {
      status: ready,
      entries: [],
      commands: [],
      modes: null,
      configOptions: [],
      usage: { used: 20, size: 100 },
      subagents: [],
    });
    expect(useAcpState.getState().panes.p1?.usage).toEqual({ used: 20, size: 100 });
  });

  test("a restart empties the context usage", () => {
    const store = useAcpState.getState();
    store.setUsage("p1", { used: 10, size: 100 });
    store.beginRestart("p1");
    expect(useAcpState.getState().panes.p1?.usage).toBeNull();
  });

  test("a snapshot replaces both and clears an earlier error", () => {
    const store = useAcpState.getState();
    store.setError("p1", "boom");
    store.setSnapshot("p1", {
      status: ready,
      entries: [message("a", "x")],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      subagents: [],
    });
    expect(useAcpState.getState().panes.p1).toEqual({
      status: ready,
      entries: [message("a", "x")],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      error: null,
    });
  });

  test("panes keep separate conversations and forget drops one", () => {
    const store = useAcpState.getState();
    store.upsertEntry("p1", message("a", "one"));
    store.upsertEntry("p2", message("a", "two"));
    store.forget("p1");
    expect(Object.keys(useAcpState.getState().panes)).toEqual(["p2"]);
  });
});

describe("acpViewState", () => {
  test("nothing known, or a session still starting with nothing to show, is loading", () => {
    expect(acpViewState(undefined)).toEqual({ kind: "loading" });
    expect(
      acpViewState({
        status: { state: "starting", resumed: false },
        entries: [],
        commands: [],
        modes: null,
        configOptions: [],
        usage: null,
        error: null,
      }),
    ).toEqual({ kind: "loading" });
  });

  test("a start that failed shows its message", () => {
    expect(
      acpViewState({
        status: null,
        entries: [],
        commands: [],
        modes: null,
        configOptions: [],
        usage: null,
        error: "no agent",
      }),
    ).toEqual({
      kind: "error",
      message: "no agent",
    });
  });

  test("a session replaying its conversation already shows what arrived", () => {
    const entries = [message("a", "x")];
    expect(
      acpViewState({
        status: { state: "starting", resumed: false },
        entries,
        commands: [],
        modes: null,
        configOptions: [],
        usage: null,
        error: null,
      }),
    ).toMatchObject({ kind: "ready", entries });
  });

  test("a stopped session still shows its transcript", () => {
    const status: AcpStatus = { state: "error", error: "died", resumed: false };
    expect(
      acpViewState({
        status,
        entries: [],
        commands: [],
        modes: null,
        configOptions: [],
        usage: null,
        error: null,
      }),
    ).toMatchObject({
      kind: "ready",
      status,
    });
  });
});
