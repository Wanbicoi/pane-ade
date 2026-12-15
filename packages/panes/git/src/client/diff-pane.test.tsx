import { afterEach, describe, expect, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { FileDiff } from "../shared/index.ts";
import { DiffPane } from "./DiffPane.tsx";

afterEach(cleanup);

const ROOT = "/home/user/pane-ade";

function mount(
  config: Record<string, unknown>,
  answer: () => Promise<FileDiff> | FileDiff,
  id = "diff-1",
) {
  const trpc = fakeTrpc({
    query(path) {
      if (path !== "git.readDiff") return undefined;
      return answer();
    },
  });
  const runtime = createTestRuntime([], { trpc: trpc.client });
  const target = {
    id,
    surfaceId: "w1",
    type: "diff",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeWorkspaceId: "w1",
    panes: [target],
  });
  render(
    <ClientProvider runtime={runtime}>
      <DiffPane pane={target} />
    </ClientProvider>,
  );
  return trpc;
}

const CONFIG = { path: "src/a.ts", workspaceId: "w1" };

describe("the diff pane", () => {
  test("it watches the file on show and the file it is compared against", async () => {
    const trpc = mount(
      { ...CONFIG, against: "docs/a.json" },
      () => ({ status: "ok", base: "a\n", current: "b\n" }),
      "diff-watch",
    );

    await waitFor(() =>
      expect(trpc.sent.find((call) => call.path === "file.watch")?.input).toEqual({
        paneId: "diff-watch",
        workspaceId: "w1",
        paths: [`${ROOT}/src/a.ts`, `${ROOT}/docs/a.json`],
      }),
    );
  });

  test("a config with no workspace reads the pane's own workspace", async () => {
    const trpc = mount(
      { path: "src/a.ts", against: "docs/a.json" },
      () => ({ status: "ok", base: "a\n", current: "b\n" }),
      "diff-own-workspace",
    );

    await waitFor(() =>
      expect(trpc.queries[0]?.input).toMatchObject({ workspaceId: "w1", path: "src/a.ts" }),
    );
    await waitFor(() =>
      expect(trpc.sent.find((call) => call.path === "file.watch")?.input).toEqual({
        paneId: "diff-own-workspace",
        workspaceId: "w1",
        paths: [`${ROOT}/src/a.ts`, `${ROOT}/docs/a.json`],
      }),
    );
  });

  test("a split diff mounts the base and the current side as two editors", async () => {
    mount(
      { ...CONFIG, layout: "split" },
      () => ({ status: "ok", base: "old line\n", current: "new line\n" }),
      "diff-two-columns",
    );

    await waitFor(() => expect(document.querySelectorAll(".cm-editor")).toHaveLength(2));
  });

  test("a unified diff mounts one editor", async () => {
    mount(CONFIG, () => ({ status: "ok", base: "old line\n", current: "new line\n" }), "diff-one");

    await waitFor(() => expect(document.querySelectorAll(".cm-editor")).toHaveLength(1));
  });

  test("shows a loading state until the diff arrives", async () => {
    mount(CONFIG, () => new Promise<FileDiff>(() => undefined), "diff-loading");

    expect(await screen.findByText("loading…")).toBeTruthy();
  });

  test("a failed read shows the git error", async () => {
    mount(
      CONFIG,
      () => {
        throw new Error("git: not a repository");
      },
      "diff-error",
    );

    expect((await screen.findByRole("alert")).textContent).toBe("git: not a repository");
  });

  test("a binary file says there is no text diff", async () => {
    mount(CONFIG, () => ({ status: "binary", base: null, current: null }), "diff-binary");

    expect(await screen.findByText("binary file — no text diff")).toBeTruthy();
  });

  test("an oversized file says there is no diff", async () => {
    mount(CONFIG, () => ({ status: "too-large", base: null, current: null }), "diff-large");

    expect(await screen.findByText("file too large — no diff")).toBeTruthy();
  });

  test("a new file is labelled above the diff", async () => {
    mount(
      CONFIG,
      () => ({ status: "ok", base: null, current: "export const a = 1;\n" }),
      "diff-new",
    );

    expect(await screen.findByText("new file")).toBeTruthy();
  });
});
