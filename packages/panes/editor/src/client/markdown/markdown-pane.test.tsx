import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { seedClientState } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MarkdownPane } from "./MarkdownPane.tsx";

afterEach(() => {
  cleanup();
  mock.restore();
});

const ROOT = "/home/user/pane-ade";

function pane(config: Record<string, unknown>, id: string) {
  return {
    id,
    surfaceId: "w1",
    type: "markdown",
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function mockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  return spyOn(globalThis, "fetch").mockImplementation(handler as typeof fetch);
}

function mount(
  config: Record<string, unknown>,
  id: string,
  commands: Record<string, (args?: Record<string, unknown>) => void> = {},
  state: Parameters<typeof seedClientState>[0] = {},
) {
  const trpc = fakeTrpc();
  const runtime = createTestRuntime([], { trpc: trpc.client, commands });
  const target = pane(config, id);
  seedClientState({
    ...state,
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
      <MarkdownPane pane={target} />
    </ClientProvider>,
  );
  return { trpc, user: userEvent.setup() };
}

describe("the markdown pane", () => {
  test("shows a loading state until the file arrives", async () => {
    mockFetch(() => new Promise<Response>(() => undefined));
    mount({ path: `${ROOT}/README.md` }, "markdown-loading");

    expect(screen.getByText("loading…")).toBeTruthy();
  });

  test("renders the file as markdown", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(new Response("# Title\n\nbody")));
    mount({ path: `${ROOT}/README.md` }, "markdown-ready");

    expect(await screen.findByRole("heading", { name: "Title" })).toBeTruthy();
    fetchMock.mockRestore();
  });

  test("a link pattern that lists the markdown pane links text in the file", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(new Response("Fixed PROJ-12 today.")));
    const ran: unknown[] = [];
    const { user } = mount(
      { path: `${ROOT}/README.md` },
      "markdown-links",
      { "test.open": (args) => ran.push(args) },
      {
        config: {
          keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
          sections: {
            links: {
              activation: "click",
              patterns: [
                { pattern: "[A-Z]{2,}-\\d+", panes: ["markdown"], command: "test.open", args: {} },
              ],
            },
          },
        },
      },
    );

    await user.click(await screen.findByRole("button", { name: "PROJ-12" }));
    expect(ran).toHaveLength(1);
    fetchMock.mockRestore();
  });

  test("a failed read shows the error and retries", async () => {
    const fetchMock = mockFetch(() =>
      Promise.resolve(Response.json({ error: "no such file" }, { status: 404 })),
    );
    const { user } = mount({ path: `${ROOT}/missing.md` }, "markdown-error");

    expect((await screen.findByRole("alert")).textContent).toBe("no such file");
    await user.click(screen.getByRole("button", { name: "retry" }));
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    fetchMock.mockRestore();
  });

  test("a large document waits for an explicit render", async () => {
    const fetchMock = mockFetch(() => Promise.resolve(new Response("x".repeat(1_000_001))));
    mount({ path: `${ROOT}/big.md` }, "markdown-large");

    expect(await screen.findByText(/characters; rendering may be slow/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "render anyway" })).toBeTruthy();
    fetchMock.mockRestore();
  });

  test("an empty document says so", async () => {
    mockFetch(() => Promise.resolve(new Response("   \n")));
    mount({ path: `${ROOT}/empty.md` }, "markdown-empty");

    expect(await screen.findByText("empty document")).toBeTruthy();
  });

  test("has no refresh button, the preview follows the file", async () => {
    mockFetch(() => Promise.resolve(new Response("# Title")));
    mount({ path: `${ROOT}/README.md` }, "markdown-no-refresh");

    await screen.findByRole("heading", { name: "Title" });
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
  });
});
