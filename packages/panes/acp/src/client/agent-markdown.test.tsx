import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { seedClientState, workbench } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import { AgentLinkContext } from "./link-context.ts";

afterEach(cleanup);

const TICKET = { pattern: "[A-Z]{2,}-\\d+", command: "test.open", args: { query: "$text" } };

function setup(text: string, patterns: Record<string, unknown>[], inPane = true) {
  const ran: Record<string, unknown>[] = [];
  const runtime = createTestRuntime([], {
    commands: { "test.open": (args) => ran.push(args ?? {}) },
  });
  seedClientState({
    config: {
      keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
      sections: {
        links: {
          activation: "ctrl-click",
          patterns: patterns.map((entry) => ({ panes: ["acp"], ...entry })),
        },
      },
    },
  });
  const origin = inPane ? { paneId: "p1", workspaceId: "w1" } : undefined;
  render(
    <ClientProvider runtime={runtime}>
      <AgentLinkContext value={origin}>
        <AgentMarkdown>{text}</AgentMarkdown>
      </AgentLinkContext>
    </ClientProvider>,
  );
  return ran;
}

describe("AgentMarkdown links", () => {
  test("a pattern that lists the acp pane turns its matches into links", () => {
    setup("Fixed PROJ-12 and PROJ-13.", [TICKET]);
    expect(screen.getAllByRole("button").map((link) => link.textContent)).toEqual([
      "PROJ-12",
      "PROJ-13",
    ]);
  });

  test("a pattern for other panes links nothing", () => {
    setup("Fixed PROJ-12.", [{ ...TICKET, panes: ["terminal"] }]);
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  test("inline code is scanned", () => {
    setup("See `PROJ-1` now.", [TICKET]);
    expect(screen.getAllByRole("button").map((link) => link.textContent)).toEqual(["PROJ-1"]);
  });

  test("a fenced block is not scanned", () => {
    setup("```\nPROJ-2\n```", [TICKET]);
    expect(screen.queryAllByRole("button", { name: /PROJ/ })).toEqual([]);
  });

  test("a plain click runs nothing", () => {
    const ran = setup("Fixed PROJ-12.", [TICKET]);
    fireEvent.click(screen.getByRole("button"));
    expect(ran).toEqual([]);
  });

  test("Ctrl-click runs the command with where it happened", () => {
    const ran = setup("Fixed PROJ-12.", [TICKET]);
    fireEvent.click(screen.getByRole("button"), { ctrlKey: true });
    expect(ran).toEqual([
      { sourcePaneId: "p1", placement: "tab", workspaceId: "w1", query: "PROJ-12" },
    ]);
  });

  test("Ctrl-Enter on a focused link runs it too", () => {
    const ran = setup("Fixed PROJ-12.", [TICKET]);
    fireEvent.keyDown(screen.getByRole("button"), { key: "Enter", ctrlKey: true });
    expect(ran).toHaveLength(1);
  });

  test("outside a pane a link shows and does nothing", () => {
    const ran = setup("Fixed PROJ-12.", [TICKET], false);
    fireEvent.click(screen.getByRole("button"), { ctrlKey: true });
    expect(ran).toEqual([]);
  });

  test("a markdown link is a link to its address", () => {
    setup("[the docs](https://a.dev/x)", []);
    expect(screen.getByRole("link", { name: "the docs" }).getAttribute("href")).toBe(
      "https://a.dev/x",
    );
  });

  const OPEN_URL = {
    pattern: "https?://[^\\s)]+",
    command: "test.open",
    placement: "tab",
    args: { query: "$text" },
  };

  test("a plain click on a markdown link opens nothing", () => {
    const ran = setup("[the docs](https://a.dev/x)", [OPEN_URL]);
    fireEvent.click(screen.getByRole("link", { name: "the docs" }));
    expect(ran).toEqual([]);
  });

  test("Ctrl-click on a markdown link runs the pattern that matches its address", () => {
    const ran = setup("[the docs](https://a.dev/x)", [OPEN_URL]);
    fireEvent.click(screen.getByRole("link", { name: "the docs" }), { ctrlKey: true });
    expect(ran).toEqual([
      { sourcePaneId: "p1", placement: "tab", workspaceId: "w1", query: "https://a.dev/x" },
    ]);
  });

  test("a markdown link no pattern matches does nothing", () => {
    const ran = setup("[the docs](https://a.dev/x)", []);
    fireEvent.click(screen.getByRole("link", { name: "the docs" }), { ctrlKey: true });
    expect(ran).toEqual([]);
  });
});

const PIXEL = { mimeType: "image/png", data: "iVBORw0KGgo=" };

function setupImages(
  text: string,
  reply: () => unknown,
  workspacePath: string | null = "/workspace/project",
) {
  const read: string[] = [];
  const trpc = fakeTrpc({
    query: (path, input) => {
      if (path === "acp.readImage") read.push((input as { path: string }).path);
      return reply();
    },
  });
  const runtime = createTestRuntime([], { trpc: trpc.client });
  seedClientState({
    workspaces:
      workspacePath === null
        ? []
        : [
            {
              id: "w1",
              name: "project",
              host: "local",
              icon: "folder-open",
              path: workspacePath,
              createdAt: 0,
              updatedAt: 0,
            },
          ],
    activeWorkspaceId: workspacePath === null ? null : "w1",
    config: {
      keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
      sections: { links: { patterns: [] } },
    },
  });
  render(
    <ClientProvider runtime={runtime}>
      <AgentLinkContext
        value={{
          paneId: "p1",
          workspaceId: "w1",
          ...(workspacePath === null ? {} : { workspaceRoot: workspacePath }),
        }}
      >
        <AgentMarkdown>{text}</AgentMarkdown>
      </AgentLinkContext>
    </ClientProvider>,
  );
  return read;
}

describe("AgentMarkdown images", () => {
  test("a markdown image of an absolute path shows the inline preview", async () => {
    const read = setupImages("Look: ![the chart](</w/my chart.png>)", () => PIXEL);
    const button = await screen.findByRole("button", { name: "Open the chart to zoom" });
    expect(button.querySelector("img")?.getAttribute("src")).toBe(
      "/api/file?workspace=w1&path=%2Fw%2Fmy+chart.png",
    );
    expect(read).toEqual([]);
  });

  test("a path alone in a paragraph, bare or in backticks, shows the image under it", async () => {
    const read = setupImages("/w/a.png\n\n`/w/b.JPG`\n\nsee /w/c.png here", () => PIXEL);
    expect(await screen.findAllByRole("img")).toHaveLength(2);
    expect(read).toEqual(["/w/a.png", "/w/b.JPG"]);
    expect(screen.getByText("/w/a.png")).toBeTruthy();
  });

  test("a path on a drive alone in a paragraph shows the image under it", async () => {
    const read = setupImages("C:/w/a.png", () => PIXEL);
    expect(await screen.findAllByRole("img")).toHaveLength(1);
    expect(read).toEqual(["C:/w/a.png"]);
  });

  test("a remote image shows like any other image", () => {
    setupImages("![a tracker](https://example.com/x.png)", () => PIXEL);
    expect(screen.getByRole("img").getAttribute("src")).toBe("https://example.com/x.png");
  });

  test("an image from an API route keeps its source", () => {
    setupImages("![chart](/api/file?workspace=w1&path=%2Fw%2Fchart.png)", () => PIXEL);
    expect(screen.getByRole("img").getAttribute("src")).toBe(
      "/api/file?workspace=w1&path=%2Fw%2Fchart.png",
    );
  });

  test("relative image paths resolve from the current workspace root", async () => {
    const cases: [string, string][] = [
      ["images/chart.png", "/workspace/project/images/chart.png"],
      ["./images/chart.png", "/workspace/project/images/chart.png"],
      ["../assets/chart.png", "/workspace/assets/chart.png"],
    ];
    for (const [source, path] of cases) {
      const read = setupImages(`![chart](${source})`, () => PIXEL);
      const button = await screen.findByRole("button", { name: "Open chart to zoom" });
      expect(button.querySelector("img")?.getAttribute("src")).toBe(
        `/api/file?workspace=w1&path=${encodeURIComponent(path).replaceAll("%20", "+")}`,
      );
      expect(read).toEqual([]);
      cleanup();
    }
  });

  test("a relative image without a current workspace shows its alt text", () => {
    setupImages("![chart](images/chart.png)", () => PIXEL, null);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open chart to zoom" })).toBeNull();
    expect(screen.getByText("chart")).toBeTruthy();
  });

  test("clicking a markdown image opens its file as a tab beside the chat", async () => {
    const calls: unknown[] = [];
    const spy = spyOn(workbench, "open").mockImplementation((request) => {
      calls.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    });
    const read = setupImages("![the chart](</w/chart.png>)", () => PIXEL);
    fireEvent.click(await screen.findByRole("button", { name: "Open the chart to zoom" }));
    spy.mockRestore();
    expect(read).toEqual([]);
    expect(calls).toEqual([
      {
        target: { kind: "file", path: "/w/chart.png" },
        from: { paneId: "p1", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
  });

  test("clicking a relative markdown image opens the resolved file as a tab", async () => {
    const calls: unknown[] = [];
    const spy = spyOn(workbench, "open").mockImplementation((request) => {
      calls.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    });
    setupImages("![chart](images/chart.png)", () => PIXEL);
    fireEvent.click(await screen.findByRole("button", { name: "Open chart to zoom" }));
    spy.mockRestore();
    expect(calls).toEqual([
      {
        target: { kind: "file", path: "/workspace/project/images/chart.png" },
        from: { paneId: "p1", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
  });

  test("clicking a markdown file link to an image opens it from the workspace root", async () => {
    const calls: unknown[] = [];
    const spy = spyOn(workbench, "open").mockImplementation((request) => {
      calls.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    });
    setupImages("[sample.svg](docs/examples/images/sample.svg)", () => PIXEL);
    await userEvent.click(screen.getByRole("button", { name: "sample.svg" }));
    spy.mockRestore();
    expect(calls).toEqual([
      {
        target: { kind: "file", path: "/workspace/project/docs/examples/images/sample.svg" },
        from: { paneId: "p1", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
  });

  test("clicking an image opens its file as a tab beside the chat", async () => {
    const calls: unknown[] = [];
    const spy = spyOn(workbench, "open").mockImplementation((request) => {
      calls.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    });
    setupImages("/w/chart.png", () => PIXEL);
    fireEvent.click(await screen.findByRole("button", { name: "Open /w/chart.png to zoom" }));
    spy.mockRestore();
    expect(calls).toEqual([
      {
        target: { kind: "file", path: "/w/chart.png" },
        from: { paneId: "p1", workspaceId: "w1" },
        placement: "tab",
      },
    ]);
  });
});

describe("AgentMarkdown tables", () => {
  test("each header cell keeps its column edge next to the agent's own th", () => {
    setup("| Key | Meaning |\n| --- | --- |\n| a | b |\n", []);
    expect(screen.getAllByRole("separator", { name: "Resize column" })).toHaveLength(2);
  });

  test("a link in a header cell is still a link beside its column edge", () => {
    setup("| See PROJ-1 | Meaning |\n| --- | --- |\n| a | b |\n", [TICKET]);
    expect(screen.getByRole("button", { name: "PROJ-1" })).toBeTruthy();
    expect(screen.getAllByRole("separator", { name: "Resize column" })).toHaveLength(2);
  });
});
