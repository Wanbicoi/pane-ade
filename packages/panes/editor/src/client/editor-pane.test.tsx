import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { type ClientRuntime, seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorPane } from "./EditorPane.tsx";
import { editorClientManifest } from "./manifest.tsx";

afterEach(cleanup);

const ROOT = "/home/user/pane-ade";

function pane(id: string, config: Record<string, unknown> = {}) {
  return {
    id,
    surfaceId: "w1",
    type: "editor",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function setup(config: Record<string, unknown> = {}, id = "editor-1") {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([editorClientManifest], { trpc: trpc.client });
  const target = pane(id, config);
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
    focusedPaneId: target.id,
  });
  return { runtime, trpc, target, user: userEvent.setup() };
}

function mount(runtime: ClientRuntime, target: ReturnType<typeof pane>) {
  return render(
    <ClientProvider runtime={runtime}>
      <EditorPane pane={target} />
    </ClientProvider>,
  );
}

function fetchResponse(body: string, status = 200): Response {
  return status === 200 ? new Response(body) : Response.json({ error: body }, { status });
}

function mockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  return spyOn(globalThis, "fetch").mockImplementation(handler as typeof fetch);
}

describe("the editor pane", () => {
  test("typing a path and opening it asks the server to update the pane", async () => {
    const { runtime, trpc, target, user } = setup({}, "editor-open");
    mount(runtime, target);

    await user.type(screen.getByLabelText("File path"), `${ROOT}/README.md`);
    await user.click(screen.getByRole("button", { name: /open/i }));

    expect(trpc.sent).toContainEqual({
      path: "pane.update",
      input: { paneId: "editor-open", config: { path: `${ROOT}/README.md` } },
    });
  });

  test("a configured file shows its text", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("hello\n")));
    const { runtime, target } = setup({ path: `${ROOT}/hello.ts` }, "editor-read");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    fetchMock.mockRestore();
  });

  test("a configured file shows line numbers", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("one\ntwo\n")));
    const { runtime, target } = setup({ path: `${ROOT}/hello.ts` }, "editor-lines");
    mount(runtime, target);

    // NOTE: The document has three lines ("one", "two", ""), so the gutter reaches 3.
    expect(await screen.findByText("3")).toBeDefined();
    fetchMock.mockRestore();
  });

  test("a pane configured with wrap shows the file's text", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("hello\n")));
    const { runtime, target } = setup({ path: `${ROOT}/hello.ts`, wrap: true }, "editor-wrapped");
    mount(runtime, target);

    expect(await screen.findByText("hello")).toBeDefined();
    fetchMock.mockRestore();
  });

  test("a failed read shows the error", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("read failed", 500)));
    const { runtime, target } = setup({ path: `${ROOT}/missing.ts` }, "editor-error");
    mount(runtime, target);

    expect((await screen.findByRole("alert")).textContent).toBe("read failed");
    fetchMock.mockRestore();
  });
});
