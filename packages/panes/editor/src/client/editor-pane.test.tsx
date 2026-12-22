import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { type ClientRuntime, seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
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

/*
 * Runs an ex command the way a user does: `:` opens vim's prompt, the text goes in, and Enter
 * submits. Exception to driving Enter with user-event: the engine submits only on a keydown
 * whose keyCode is 13, which user-event does not set. Remove this dispatch once it does.
 */
async function runEx(user: UserEvent, editor: HTMLElement, command: string): Promise<void> {
  await user.click(editor);
  await user.keyboard(":");
  const prompt = document.querySelector<HTMLInputElement>(".cm-vim-panel input");
  if (!prompt) throw new Error("vim's ex prompt did not open");
  await user.type(prompt, command);
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
  Object.defineProperty(enter, "keyCode", { value: 13 });
  prompt.dispatchEvent(enter);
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

  test("the ex command :w saves the file", async () => {
    const writes: string[] = [];
    const fetchMock = mockFetch((input, init) => {
      if (init?.method === "PUT") writes.push(String(input));
      return Promise.resolve(fetchResponse("hello\n"));
    });
    const { runtime, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-w");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await runEx(user, editor, "w");

    await waitFor(() => expect(writes).toHaveLength(1));
    fetchMock.mockRestore();
  });

  test("the ex command :q closes the pane", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("hello\n")));
    const { runtime, trpc, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-q");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await runEx(user, editor, "q");

    await waitFor(() =>
      expect(trpc.sent).toContainEqual(expect.objectContaining({ path: "pane.close" })),
    );
    fetchMock.mockRestore();
  });

  test("the ex command :wq saves, then closes the pane", async () => {
    const writes: string[] = [];
    const fetchMock = mockFetch((input, init) => {
      if (init?.method === "PUT") writes.push(String(input));
      return Promise.resolve(fetchResponse("hello\n"));
    });
    const { runtime, trpc, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-wq");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await runEx(user, editor, "wq");

    await waitFor(() =>
      expect(trpc.sent).toContainEqual(expect.objectContaining({ path: "pane.close" })),
    );
    expect(writes).toHaveLength(1);
    fetchMock.mockRestore();
  });

  test("the ex command :wq keeps the pane open when the save fails", async () => {
    const fetchMock = mockFetch((_input, init) =>
      Promise.resolve(
        init?.method === "PUT" ? fetchResponse("disk full", 500) : fetchResponse("hello\n"),
      ),
    );
    const { runtime, trpc, target, user } = setup(
      { path: `${ROOT}/hello.ts` },
      "editor-ex-wq-fail",
    );
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await runEx(user, editor, "wq");

    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
    expect(trpc.sent).not.toContainEqual(expect.objectContaining({ path: "pane.close" }));
    fetchMock.mockRestore();
  });

  test("the ex command :x saves unsaved edits, then closes the pane", async () => {
    const writes: string[] = [];
    const fetchMock = mockFetch((input, init) => {
      if (init?.method === "PUT") writes.push(String(input));
      return Promise.resolve(fetchResponse("hello\n"));
    });
    const { runtime, trpc, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-x");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard("x");
    await runEx(user, editor, "x");

    await waitFor(() =>
      expect(trpc.sent).toContainEqual(expect.objectContaining({ path: "pane.close" })),
    );
    expect(writes).toHaveLength(1);
    fetchMock.mockRestore();
  });

  test("the ex command :x keeps the pane open when the save fails", async () => {
    const fetchMock = mockFetch((_input, init) =>
      Promise.resolve(
        init?.method === "PUT" ? fetchResponse("disk full", 500) : fetchResponse("hello\n"),
      ),
    );
    const { runtime, trpc, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-x-fail");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard("x");
    await runEx(user, editor, "x");

    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
    expect(trpc.sent).not.toContainEqual(expect.objectContaining({ path: "pane.close" }));
    fetchMock.mockRestore();
  });

  test("the ex command :q refuses to close a pane with unsaved edits", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("hello\n")));
    const { runtime, trpc, target, user } = setup(
      { path: `${ROOT}/hello.ts` },
      "editor-ex-q-dirty",
    );
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard("x");
    await runEx(user, editor, "q");

    expect((await screen.findByRole("alert")).textContent).toContain("No write since last change");
    expect(trpc.sent).not.toContainEqual(expect.objectContaining({ path: "pane.close" }));
    fetchMock.mockRestore();
  });

  test("the ex command :q! closes a pane with unsaved edits", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(fetchResponse("hello\n")));
    const { runtime, trpc, target, user } = setup({ path: `${ROOT}/hello.ts` }, "editor-ex-q-bang");
    mount(runtime, target);

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard("x");
    await runEx(user, editor, "q!");

    await waitFor(() =>
      expect(trpc.sent).toContainEqual(expect.objectContaining({ path: "pane.close" })),
    );
    fetchMock.mockRestore();
  });
});
