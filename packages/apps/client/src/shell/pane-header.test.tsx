import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { CLIENT_MANIFESTS } from "@pane-ade/composition/client";
import { PaneHost } from "@pane-ade/shell";
import { type Pane, seedClientState, workbench } from "@pane-ade/ui";
import { ClientProvider, createClientRuntime, createUiClient } from "@pane-ade/ui/host";
import { fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { builtinManifest } from "../builtin.tsx";

// The pane header belongs to the shell, so these tests mount a pane through PaneHost with
// every pane's client manifest, and drive its header buttons the way a user does.

afterEach(() => {
  cleanup();
  // A test that spied on fetch or a command must not leave it behind for the next one.
  mock.restore();
});

const ROOT = "/home/user/pane-ade";
const NOW = 1_700_000_000_000;

function pane(id: string, type: string, config: Record<string, unknown> = {}): Pane {
  return {
    id,
    surfaceId: "w1",
    type,
    config,
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function fileResponse(body: string, status = 200): Response {
  return new Response(body, { status });
}

function mockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  // Bun's fetch also carries `preconnect`; the mock keeps the real one so the types line up.
  const fake = Object.assign(handler, { preconnect: fetch.preconnect });
  return spyOn(globalThis, "fetch").mockImplementation(fake);
}

// The header's buttons are native buttons; a query that finds anything else fails the test.
function button(name: string): HTMLButtonElement {
  const found = screen.getByRole("button", { name });
  if (!(found instanceof HTMLButtonElement)) throw new Error(`"${name}" is not a button`);
  return found;
}

interface MountOptions {
  /** Answers the tRPC queries a pane body reads; everything else gets no answer. */
  query?: (path: string, input: unknown) => unknown;
  /** Answers the tRPC mutations a pane sends when it opens; everything else gets no answer. */
  mutate?: (path: string, input: unknown) => unknown;
}

function mount(target: Pane, options: MountOptions = {}) {
  const trpc = fakeTrpc({ query: options.query, mutate: options.mutate });
  const client = createUiClient();
  client.trpc = trpc.client;
  const runtime = createClientRuntime(
    [builtinManifest, ...CLIENT_MANIFESTS],
    {},
    BUILTIN_CATALOG.commands.commands,
    client,
  );
  seedClientState({
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    activeWorkspaceId: "w1",
    panes: [target],
    // The shell's panes by workspace: a pane the shell knows is open, and its session is kept.
    panesByWorkspace: { w1: [target] },
    focusedPaneId: target.id,
  });
  const rendered = render(
    <ClientProvider runtime={runtime}>
      <PaneHost paneId={target.id} />
    </ClientProvider>,
  );
  return { ...rendered, trpc, user: userEvent.setup() };
}

function paneUpdates(trpc: ReturnType<typeof fakeTrpc>) {
  return trpc.sent.filter((call) => call.path === "pane.update");
}

// The navigator's history is client-wide state: a pane mounted by an earlier test writes its
// places into it. These run first, while nothing has been visited yet.
describe("the navigator's pane header", () => {
  const stop = (id: string, parentId: string | null, at: number, label: string) => ({
    id,
    parentId,
    at,
    visitedChild: null,
    anchor: null,
    place: {
      paneType: "editor",
      paneId: "p1",
      workspaceId: "w1",
      config: { path: `/w/${label}` },
      view: null,
      label,
    },
  });

  test("Go back and Go forward are both disabled with no history", async () => {
    mount(pane("nav-empty", "navigator"), {
      query: (path) => (path === "navigator.load" ? { stops: [], current: null } : undefined),
    });

    expect(screen.getByText("no places yet")).toBeTruthy();
    expect(button("Go back").disabled).toBe(true);
    expect(button("Go forward").disabled).toBe(true);
  });

  test("Go back is offered below a stop and Go forward above one", async () => {
    const stops = [
      stop("a", null, 1, "a.ts"),
      stop("b", "a", 2, "b.ts"),
      stop("c", "b", 3, "c.ts"),
    ];
    mount(pane("nav-branch", "navigator"), {
      query: (path) => (path === "navigator.load" ? { stops, current: "b" } : undefined),
    });

    await waitFor(() => expect(button("Go back").disabled).toBe(false));
    expect(button("Go forward").disabled).toBe(false);
  });
});

describe("the editor's pane header", () => {
  test("the word wrap button shows the pane's setting and stores the other one", async () => {
    mockFetch(() => Promise.resolve(fileResponse("hello\n")));
    const { trpc, user } = mount(pane("editor-wrap", "editor", { path: `${ROOT}/hello.ts` }));

    const wrap = await screen.findByRole("button", { name: "Word wrap" });
    expect(wrap.getAttribute("aria-pressed")).toBe("false");
    await user.click(wrap);

    expect(paneUpdates(trpc)).toEqual([
      {
        path: "pane.update",
        input: {
          paneId: "editor-wrap",
          config: { path: `${ROOT}/hello.ts`, wrap: true },
        },
      },
    ]);
  });

  test("a pane configured with wrap shows the button pressed", async () => {
    mockFetch(() => Promise.resolve(fileResponse("hello\n")));
    mount(pane("editor-wrapped", "editor", { path: `${ROOT}/hello.ts`, wrap: true }));

    const wrap = await screen.findByRole("button", { name: "Word wrap" });
    expect(wrap.getAttribute("aria-pressed")).toBe("true");
  });

  test("Save is disabled until the text changes, then marks the title and writes the file", async () => {
    const fetchMock = mockFetch((_input, init) =>
      Promise.resolve(init?.method === "PUT" ? fileResponse("") : fileResponse("hello\n")),
    );
    const { user } = mount(pane("editor-save", "editor", { path: `${ROOT}/hello.ts` }));

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    expect(button("Save file").disabled).toBe(true);
    expect(screen.queryByText(/hello\.ts •/)).toBeNull();

    await user.click(editor);
    await user.keyboard("i!");

    expect(await screen.findByText("hello.ts •")).toBeTruthy();
    expect(button("Save file").disabled).toBe(false);
    await user.click(button("Save file"));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true),
    );
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(put?.[0]).toBe(`/api/file?workspace=w1&path=${encodeURIComponent(`${ROOT}/hello.ts`)}`);
    expect(String(put?.[1]?.body)).toContain("!");
  });

  // Types `keys` into the editor of a pane showing "hello", and returns the editor's text.
  async function typeInto(id: string, config: Record<string, unknown>, keys: string) {
    mockFetch(() => Promise.resolve(fileResponse("hello\n")));
    const { user } = mount(pane(id, "editor", { path: `${ROOT}/hello.ts`, ...config }));
    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard(keys);
    return editor.textContent;
  }

  test("vim keys are on by default", async () => {
    expect(await typeInto("editor-vim", {}, "x")).not.toContain("hello");
  });

  test("a pane with vim off types text directly", async () => {
    expect(await typeInto("editor-novim", { vim: false }, "x")).toContain("xhello");
  });

  test("a vim yank copies to the system clipboard by default", async () => {
    const writeText = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await typeInto("editor-yank", {}, "yy");
    expect(writeText).toHaveBeenCalledWith("hello\n");
  });

  test("a pane with vimClipboard off keeps a yank out of the system clipboard", async () => {
    const writeText = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await typeInto("editor-yank-off", { vimClipboard: false }, "yy");
    expect(writeText).not.toHaveBeenCalled();
  });

  test("a markdown file offers a preview; another file does not", async () => {
    mockFetch(() => Promise.resolve(fileResponse("# Title")));
    const { unmount } = mount(pane("editor-md", "editor", { path: `${ROOT}/README.md` }));

    expect(await screen.findByRole("button", { name: "Preview markdown" })).toBeTruthy();
    unmount();
    cleanup();

    mount(pane("editor-ts", "editor", { path: `${ROOT}/hello.ts` }));
    await screen.findByRole("button", { name: "Word wrap" });
    expect(screen.queryByRole("button", { name: "Preview markdown" })).toBeNull();
  });
});

describe("a failed save from the editor's header", () => {
  test("shows the error and keeps the text", async () => {
    mockFetch((_input, init) =>
      Promise.resolve(
        init?.method === "PUT"
          ? Response.json({ error: "disk is full" }, { status: 500 })
          : fileResponse("hello\n"),
      ),
    );
    const { user } = mount(pane("editor-save-error", "editor", { path: `${ROOT}/hello.ts` }));

    const editor = await screen.findByRole("textbox");
    await waitFor(() => expect(editor.textContent).toContain("hello"));
    await user.click(editor);
    await user.keyboard("i!");
    await user.click(await screen.findByRole("button", { name: "Save file" }));

    expect((await screen.findByRole("alert")).textContent).toBe("disk is full");
    expect(screen.getByRole("textbox").textContent).toContain("!");
  });
});

describe("the markdown pane's header", () => {
  test("Open in editor opens the file in the editor view", async () => {
    mockFetch(() => Promise.resolve(fileResponse("# Title")));
    const { user } = mount(pane("markdown-edit", "markdown", { path: `${ROOT}/README.md` }));
    const runCommand = spyOn(workbench, "runCommand").mockImplementation(() => undefined);

    await user.click(await screen.findByRole("button", { name: "Open in editor" }));

    expect(runCommand.mock.calls).toEqual([["editor.openFile", { path: `${ROOT}/README.md` }]]);
  });
});

describe("the image's pane header", () => {
  const READY_HEADERS = {
    "content-length": "48213",
    "content-type": "image/png",
  };

  test("the zoom buttons change the zoom of the image", async () => {
    mockFetch(() => Promise.resolve(new Response(null, { status: 200, headers: READY_HEADERS })));
    const { user } = mount(pane("image-zoom", "image", { path: "/work/shot.png" }));

    const image = await screen.findByAltText("shot.png");
    Object.defineProperty(image, "naturalWidth", { value: 800 });
    Object.defineProperty(image, "naturalHeight", { value: 600 });
    fireEvent.load(image);
    expect(screen.getByText(/100%/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText(/115%/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText(/100%/)).toBeTruthy();
  });

  test("an SVG offers its source in the editor", async () => {
    mockFetch(() => Promise.resolve(new Response(null, { status: 200, headers: READY_HEADERS })));
    const { user } = mount(pane("image-svg", "image", { path: "/work/logo.svg" }));
    const runCommand = spyOn(workbench, "runCommand").mockImplementation(() => undefined);

    await user.click(await screen.findByRole("button", { name: "Open in editor" }));

    expect(runCommand.mock.calls).toEqual([["editor.openFile", { path: "/work/logo.svg" }]]);
  });

  test("a raster image offers no editor", async () => {
    mockFetch(() => Promise.resolve(new Response(null, { status: 200, headers: READY_HEADERS })));
    mount(pane("image-png", "image", { path: "/work/shot.png" }));

    await screen.findByAltText("shot.png");
    expect(screen.queryByRole("button", { name: "Open in editor" })).toBeNull();
  });
});

describe("the video's pane header", () => {
  test("Reload probes the video again", async () => {
    const probe = mockFetch(() => Promise.resolve(fileResponse("", 200)));
    const { user } = mount(pane("video-reload", "video", { path: "/work/demo.mp4" }));

    const reload = await screen.findByRole("button", { name: "Reload video" });
    const before = probe.mock.calls.length;
    await user.click(reload);

    await waitFor(() => expect(probe.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("the diff's pane header", () => {
  const CONFIG = { path: "src/a.ts", workspaceId: "w1" };
  const diff = (base: string, current: string) => ({ status: "ok", base, current });

  test("the word wrap button shows the pane's setting and stores the other one", async () => {
    const { trpc, user } = mount(pane("diff-wrap", "diff", { ...CONFIG, wrap: true }), {
      query: (path) => (path === "git.readDiff" ? diff("a\n", "b\n") : undefined),
    });

    const wrap = await screen.findByRole("button", { name: "Word wrap" });
    expect(wrap.getAttribute("aria-pressed")).toBe("true");
    await user.click(wrap);

    expect(paneUpdates(trpc)).toEqual([
      { path: "pane.update", input: { paneId: "diff-wrap", config: { ...CONFIG, wrap: false } } },
    ]);
  });

  test("the layout button shows the pane's layout and stores the other one", async () => {
    const { trpc, user } = mount(pane("diff-layout", "diff", CONFIG), {
      query: (path) => (path === "git.readDiff" ? diff("a\n", "b\n") : undefined),
    });

    const side = await screen.findByRole("button", { name: "Show side by side" });
    expect(side.getAttribute("aria-pressed")).toBe("false");
    await user.click(side);

    expect(paneUpdates(trpc)).toEqual([
      {
        path: "pane.update",
        input: { paneId: "diff-layout", config: { ...CONFIG, layout: "split" } },
      },
    ]);
  });

  test("the whitespace button shows and stores the pane's setting", async () => {
    const { trpc, user } = mount(
      pane("diff-whitespace", "diff", { ...CONFIG, ignoreWhitespace: true }),
      {
        query: (path) => (path === "git.readDiff" ? diff("a\n", " a\n") : undefined),
      },
    );

    const ignore = await screen.findByRole("button", { name: "Ignore whitespace changes" });
    expect(ignore.getAttribute("aria-pressed")).toBe("true");
    await user.click(ignore);

    expect(paneUpdates(trpc)).toEqual([
      {
        path: "pane.update",
        input: { paneId: "diff-whitespace", config: { ...CONFIG, ignoreWhitespace: false } },
      },
    ]);
  });

  test("the change buttons can be pressed through a diff with changes, and the diff stays on screen", async () => {
    const { user } = mount(pane("diff-chunks", "diff", CONFIG), {
      query: (path) =>
        path === "git.readDiff" ? diff("a\nb\nc\nd\ne\n", "a\nB\nc\nd\nE\n") : undefined,
    });

    await user.click(await screen.findByRole("button", { name: "Next change" }));
    await user.click(button("Next change"));
    await user.click(button("Previous change"));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).toContain("E");
  });

  test("the reload button reads the diff again", async () => {
    const { trpc, user } = mount(pane("diff-reload", "diff", CONFIG), {
      query: (path) => (path === "git.readDiff" ? diff("a\n", "b\n") : undefined),
    });
    const reads = () => trpc.queries.filter((call) => call.path === "git.readDiff");
    await waitFor(() => expect(reads()).toHaveLength(1));

    await user.click(await screen.findByRole("button", { name: "Read the diff again" }));

    await waitFor(() => expect(reads()).toHaveLength(2));
  });
});

describe("the review's pane header", () => {
  const FILES = {
    repo: true,
    truncated: false,
    changes: [{ path: "src/a.ts", status: "modified" }],
  };

  test("offers the diff's layout, wrap and whitespace buttons, and no change buttons", async () => {
    mount(pane("review-buttons", "review", { workspaceId: "w1", range: "main...HEAD" }), {
      query: (path) => {
        if (path === "git.listChanges") return FILES;
        if (path === "git.readDiff") return { status: "ok", base: "a\n", current: "b\n" };
        return undefined;
      },
    });

    await screen.findByRole("button", { name: "Show side by side" });
    for (const name of ["Read the diff again", "Ignore whitespace changes", "Word wrap"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: "Next change" })).toBeNull();
  });

  test("a button stores its setting in the review's config", async () => {
    const { trpc, user } = mount(
      pane("review-store", "review", { workspaceId: "w1", range: "main...HEAD" }),
      {
        query: (path) => {
          if (path === "git.listChanges") return FILES;
          if (path === "git.readDiff") return { status: "ok", base: "a\n", current: "b\n" };
          return undefined;
        },
      },
    );

    await user.click(await screen.findByRole("button", { name: "Ignore whitespace changes" }));

    expect(paneUpdates(trpc)).toEqual([
      {
        path: "pane.update",
        input: {
          paneId: "review-store",
          config: { workspaceId: "w1", range: "main...HEAD", ignoreWhitespace: true },
        },
      },
    ]);
  });

  test("the reload button reads the file list again", async () => {
    let lists = 0;
    const { user } = mount(
      pane("review-reload", "review", { workspaceId: "w1", range: "main...HEAD" }),
      {
        query: (path) => {
          if (path === "git.listChanges") {
            lists += 1;
            return FILES;
          }
          if (path === "git.readDiff") return { status: "ok", base: "a\n", current: "b\n" };
          return undefined;
        },
      },
    );
    await waitFor(() => expect(lists).toBe(1));

    await user.click(await screen.findByRole("button", { name: "Read the diff again" }));

    await waitFor(() => expect(lists).toBe(2));
  });
});

describe("the agents' pane header", () => {
  test("the workspace and group switches start unpressed and press on when chosen", async () => {
    const { user } = mount(pane("agents-switch", "agents"));

    const group = await screen.findByRole("button", { name: "Group by workspace" });
    expect(group.getAttribute("aria-pressed")).toBe("false");
    expect(button("This workspace only").getAttribute("aria-pressed")).toBe("false");

    await user.click(group);

    expect(button("Group by workspace").getAttribute("aria-pressed")).toBe("true");
    expect(button("This workspace only").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("the terminal panes list's pane header", () => {
  test("shows the list's title in the header and its count in the body", async () => {
    mount(pane("list-header", "panes"));

    expect(await screen.findByText("terminal panes")).toBeTruthy();
    expect(screen.getByText("No terminal panes. Add one from the toolbar.")).toBeTruthy();
  });
});

describe("the workspaces pane's header", () => {
  test("Mobile view is pressed while this device shows the mobile view", async () => {
    const { user } = mount(pane("workspaces-header", "workspaces"));

    expect(
      (await screen.findByRole("button", { name: "Mobile view" })).getAttribute("aria-pressed"),
    ).toBe("false");
    await user.click(button("Mobile view"));

    expect(button("Mobile view").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the agent chat's pane header", () => {
  // The chat's session arrives as the answer to the server's open call, as it does in the app.
  const session = (status: Record<string, unknown>) => ({
    status: { state: "ready", resumed: false, agent: "Claude Agent", ...status },
    entries: [],
    commands: [],
    modes: null,
    configOptions: [],
    usage: null,
    subagents: [],
  });

  // The chat's session is kept per pane id for the whole run, so each test has its own pane.
  function mountChat(id: string, status: Record<string, unknown>) {
    return mount(pane(id, "acp"), {
      mutate: (path) => (path === "acp.open" ? session(status) : undefined),
    });
  }

  test("shows the session's title, or the agent's name until the session has one", async () => {
    mountChat("chat-title", { title: "Fix the parser" });
    expect(await screen.findByText("Fix the parser")).toBeTruthy();
  });

  test("the agent's name stands in for a session that has no title yet", async () => {
    mountChat("chat-name", {});
    expect(await screen.findByText("Claude Agent")).toBeTruthy();
  });

  test("a new session starts over on the server", async () => {
    const { trpc, user } = mountChat("chat-new", {});

    await user.click(await screen.findByRole("button", { name: "Start a new session" }));

    await waitFor(() => expect(trpc.mutations.map((call) => call.path)).toContain("acp.restart"));
  });

  test("Earlier sessions is offered only by an agent that can list them", async () => {
    mountChat("chat-no-list", { canList: false });
    await screen.findByRole("button", { name: "Start a new session" });
    expect(screen.queryByRole("button", { name: "Earlier sessions" })).toBeNull();
  });

  test("Earlier sessions stays enabled while a turn is running", async () => {
    mountChat("chat-busy", { canList: true, state: "busy" });
    const picker = await screen.findByRole("button", { name: "Earlier sessions" });
    expect(picker.hasAttribute("disabled")).toBe(false);
  });
});

describe("the explorer's pane header", () => {
  test("the title is the workspace's name, and the switches start in their defaults", async () => {
    mount(pane("explorer-header", "explorer"));

    expect(await screen.findByText("pane-ade")).toBeTruthy();
    expect(button("Changed files only").getAttribute("aria-pressed")).toBe("false");
    expect(button("Follow the editor file").getAttribute("aria-pressed")).toBe("true");
    expect(button("Show hidden files").getAttribute("aria-pressed")).toBe("false");
  });

  test("Show hidden files and Follow the editor file flip when chosen", async () => {
    const { user } = mount(pane("explorer-toggles", "explorer"));

    await user.click(await screen.findByRole("button", { name: "Show hidden files" }));
    await user.click(button("Follow the editor file"));

    expect(button("Show hidden files").getAttribute("aria-pressed")).toBe("true");
    expect(button("Follow the editor file").getAttribute("aria-pressed")).toBe("false");
  });

  test("a pane limited to a range offers Leave the range and no changes switch", async () => {
    mount(pane("explorer-ranged", "explorer", { range: "main...HEAD" }));

    await screen.findByRole("button", { name: "Leave the range" });

    expect(screen.queryByRole("button", { name: "Changed files only" })).toBeNull();
  });

  test("leaving the range clears it from the pane's config", async () => {
    const { trpc, user } = mount(
      pane("explorer-range-clear", "explorer", { range: "main...HEAD" }),
    );

    await user.click(await screen.findByRole("button", { name: "Leave the range" }));

    expect(paneUpdates(trpc)).toEqual([
      { path: "pane.update", input: { paneId: "explorer-range-clear", config: {} } },
    ]);
  });
});
