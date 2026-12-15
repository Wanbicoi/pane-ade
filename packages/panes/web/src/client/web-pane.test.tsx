import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WebPane } from "./WebPane.tsx";

afterEach(cleanup);

const NOW = 1_700_000_000_000;

/** A `fetch` that answers every request with `response()`. */
function fetchAnswering(response: () => Response): typeof fetch {
  return Object.assign(async () => response(), { preconnect: () => {} });
}

function pane(config: Record<string, unknown>, id = "web-1") {
  return {
    id,
    surfaceId: "w1",
    type: "web",
    config,
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function mount(
  config: Record<string, unknown>,
  id?: string,
  commands: Record<string, (args?: Record<string, unknown>) => void> = {},
) {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([], { trpc: trpc.client, commands });
  const target = pane(config, id);
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: "/home/user/pane-ade",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeWorkspaceId: "w1",
    panes: [target],
  });
  render(
    <ClientProvider runtime={runtime}>
      <WebPane pane={target} />
    </ClientProvider>,
  );
  return { trpc, user: userEvent.setup() };
}

describe("the web pane", () => {
  test("asks for a URL before it has one", () => {
    mount({}, "web-empty");

    expect(screen.getByText("enter a URL to open it here")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "URL" })).toBeTruthy();
  });

  test("a non-http URL is rejected with a message", async () => {
    const { trpc, user } = mount({}, "web-invalid");

    await user.type(screen.getByRole("textbox", { name: "URL" }), "file:///etc/passwd");
    await user.click(screen.getByRole("button", { name: "go" }));

    expect(screen.getByRole("alert").textContent).toBe("enter an http(s) URL");
    expect(trpc.sent).toEqual([]);
  });

  test("a valid URL asks the server to update the pane", async () => {
    const { trpc, user } = mount({}, "web-valid");

    await user.type(screen.getByRole("textbox", { name: "URL" }), "https://example.com");
    await user.click(screen.getByRole("button", { name: "go" }));

    expect(trpc.sent).toContainEqual({
      path: "pane.update",
      input: { paneId: "web-valid", config: { url: "https://example.com/" } },
    });
  });

  test("a configured URL renders the sandboxed frame", () => {
    mount({ url: "https://example.com/" }, "web-frame");

    const frame = screen.getByTitle("example.com");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms allow-downloads");
    expect(screen.getByText(/Some sites block embedding/)).toBeTruthy();
  });

  test("reload replaces the frame", async () => {
    const { user } = mount({ url: "https://example.com/" }, "web-reload");
    const before = screen.getByTitle("example.com");

    await user.click(screen.getByRole("button", { name: "Reload page" }));

    expect(screen.getByTitle("example.com")).not.toBe(before);
  });

  test("a local HTML file offers its source in the editor", async () => {
    const openFile = mock((_args?: Record<string, unknown>) => undefined);
    const url = `${window.location.origin}/api/file?workspace=w1&path=%2Fwork%2Fpage.html`;
    const { user } = mount({ url }, "web-local-html", { "editor.openFile": openFile });

    await user.click(screen.getByRole("button", { name: "Open in editor" }));

    expect(openFile.mock.calls).toEqual([[{ path: "/work/page.html" }]]);
  });

  test("a remote page offers no editor", () => {
    mount({ url: "https://example.com/page.html" }, "web-remote-html");

    expect(screen.queryByRole("button", { name: "Open in editor" })).toBeNull();
  });

  test("a local file that is not HTML offers no editor", () => {
    const url = `${window.location.origin}/api/file?workspace=w1&path=%2Fwork%2Fnotes.txt`;
    mount({ url }, "web-local-text");
    expect(screen.queryByRole("button", { name: "Open in editor" })).toBeNull();
  });

  test("a local file the server refuses shows its reason, not the frame", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      fetchAnswering(
        () =>
          new Response(JSON.stringify({ error: "file too large (see files.maxBytes)" }), {
            status: 400,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    try {
      const url = `${window.location.origin}/api/file?workspace=w1&path=%2Fwork%2Fbig.html`;
      mount({ url }, "web-refused");
      expect((await screen.findByRole("alert")).textContent).toContain("file too large");
      expect(screen.queryByTitle(window.location.host)).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test("a local file the server accepts loads the frame", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
      fetchAnswering(() => new Response("<p>hi</p>")),
    );
    try {
      const url = `${window.location.origin}/api/file?workspace=w1&path=%2Fwork%2Fpage.html`;
      mount({ url }, "web-accepted");
      expect(await screen.findByTitle(window.location.host)).toBeTruthy();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
