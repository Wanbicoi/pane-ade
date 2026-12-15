import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest, SearchProvider } from "@pane-ade/sdk/client";
import { clientState, seedClientState, seedStore } from "@pane-ade/ui";
import { ClientProvider } from "@pane-ade/ui/host";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SEARCH_PROVIDERS } from "./providers.ts";
import { SearchPane } from "./SearchPane.tsx";
import { useSearchState } from "./state.ts";

afterEach(() => {
  cleanup();
  seedStore(useSearchState, {
    query: "",
    session: null,
    picking: null,
    kind: null,
    autoOpen: false,
  });
});

const ROOT = "/home/user/pane-ade";
const NOW = 1_700_000_000_000;

const PANE = {
  id: "search-pane",
  surfaceId: "w1",
  type: "search",
  config: {},
  sort: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const CONTRIBUTED: readonly SearchProvider[] = [
  {
    kind: "file",
    prefix: "@",
    fetch: async ({ query }) => ({
      results: query.includes("a")
        ? [
            {
              key: `file:${ROOT}/src/a.ts`,
              title: "a.ts",
              subtitle: "src/a.ts",
              complete: "src/a.ts",
              score: 80,
              run: () => {},
            },
          ]
        : [],
    }),
  },
  { kind: "text", prefix: "#", mixed: false, fetch: async () => ({ results: [] }) },
];

const PROVIDERS: ClientManifest = {
  id: "search-providers",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  searchProviders: [
    ...CONTRIBUTED,
    ...SEARCH_PROVIDERS.filter((provider) => provider.kind !== "file" && provider.kind !== "text"),
  ],
};

function setup(focusedPaneId: string | null = PANE.id) {
  const ran: string[] = [];
  const trpc = fakeTrpc({ query: () => undefined });
  const runtime = createTestRuntime([PROVIDERS], {
    trpc: trpc.client,
    commandMeta: [
      { id: "test.command", title: "Test command", group: "test" },
      { id: "test.pick", title: "Test pick", group: "test" },
      { id: "test.scope", title: "Test scope", group: "test" },
    ],
    commands: {
      "test.command": () => ran.push("test.command"),
      "test.pick": () => {
        const search = useSearchState.getState();
        void search.startPick(search.beginSession(), { kind: "file" });
      },
      "test.scope": () => useSearchState.getState().startScoped("file"),
    },
  });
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
    panes: [PANE],
    focusedPaneId,
  });
  render(
    <ClientProvider runtime={runtime}>
      <SearchPane pane={PANE} />
    </ClientProvider>,
  );
  return { trpc, ran, user: userEvent.setup() };
}

function input(): HTMLInputElement {
  return screen.getByRole("textbox", { name: "Search everything" }) as HTMLInputElement;
}

describe("the search pane", () => {
  test("typing filters the results by role", async () => {
    const { user } = setup();

    expect(await screen.findByRole("option", { name: /Test command/ })).toBeTruthy();
    await user.type(input(), "a");

    expect(await screen.findByRole("option", { name: /pane-ade/ })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("option", { name: /a\.ts/ })).toBeTruthy());
  });

  test("arrow keys move the selection", async () => {
    const { user } = setup();

    const options = await screen.findAllByRole("option");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(options[1]?.getAttribute("aria-selected")).toBe("false");

    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");

    await user.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  test("Enter runs the selected result and closes the pane", async () => {
    const { trpc, ran, user } = setup();

    await screen.findByRole("option", { name: /Test command/ });
    await user.keyboard("{Enter}");

    expect(ran).toEqual(["test.command"]);
    expect(trpc.sent).toContainEqual({ path: "pane.close", input: { paneId: PANE.id } });
  });

  test("auto-open accepts the only result once the search settles", async () => {
    seedStore(useSearchState, { query: "@ a.ts", autoOpen: true });
    const { trpc } = setup();

    await waitFor(() =>
      expect(trpc.sent).toContainEqual({ path: "pane.close", input: { paneId: PANE.id } }),
    );
  });

  test("auto-open leaves several results for the user to choose", async () => {
    seedStore(useSearchState, { query: "a", autoOpen: true });
    const { trpc } = setup();

    await screen.findByRole("option", { name: /a\.ts/ });
    expect(trpc.sent).not.toContainEqual({ path: "pane.close", input: { paneId: PANE.id } });
  });

  test("Escape clears the query, then closes the pane", async () => {
    const { trpc, user } = setup();

    await user.type(input(), "pane-ade");
    expect(input().value).toBe("pane-ade");

    await user.keyboard("{Escape}");
    expect(input().value).toBe("");

    await user.keyboard("{Escape}");
    expect(trpc.sent).toContainEqual({ path: "pane.close", input: { paneId: PANE.id } });
  });

  test("Right arrow cycles through the prefixes the providers declare, in registration order", async () => {
    const { user } = setup();

    await user.keyboard("{ArrowRight}");
    expect(input().value).toBe("@ ");
    expect(screen.getByText("@ file")).toBeTruthy();

    await user.keyboard("{ArrowRight}");
    expect(input().value).toBe("# ");

    await user.keyboard("{ArrowRight}");
    expect(input().value).toBe("> ");
    expect(screen.getByText("> command")).toBeTruthy();

    await user.keyboard("{ArrowRight}");
    expect(input().value).toBe("~ ");

    await user.keyboard("{ArrowRight}");
    expect(input().value).toBe("% ");
    expect(screen.getByText("% theme")).toBeTruthy();

    await user.keyboard("{ArrowRight}");
    expect(input().value.trim()).toBe("");
  });

  test("Left arrow goes back a scope, and the current scope is highlighted", async () => {
    const { user } = setup();
    const active = () =>
      [
        ...document.querySelectorAll('[data-pane-ade-slot="search-scope"][aria-current="true"]'),
      ].map((el) => el.textContent?.trim());
    expect(active()).toEqual(["all"]);

    await user.keyboard("{ArrowRight}");
    expect(active()).toEqual(["@ file"]);

    await user.keyboard("{ArrowLeft}");
    expect(active()).toEqual(["all"]);
    await user.keyboard("{ArrowLeft}");
    expect(input().value).toBe("% ");
    expect(active()).toEqual(["% theme"]);
  });

  test("arrows move the caret instead once text is typed after the prefix", async () => {
    const { user } = setup();
    await user.keyboard("{ArrowRight}");
    await user.type(input(), "ab");
    await user.keyboard("{ArrowLeft}");
    expect(input().value).toBe("@ ab");
  });

  test("Tab completes the query with the selected row, keeping the scope prefix", async () => {
    const { user } = setup();
    await user.keyboard("{ArrowRight}");
    await user.type(input(), "a");
    await screen.findByRole("option", { name: /a\.ts/ });

    await user.keyboard("{Tab}");
    expect(input().value).toBe("@ src/a.ts");
  });

  test("closes once when another pane takes focus", async () => {
    const { trpc } = setup();
    const closes = () => trpc.sent.filter((call) => call.path === "pane.close");

    clientState().focus("other-pane");
    clientState().focus("third-pane");

    expect(closes()).toEqual([{ path: "pane.close", input: { paneId: PANE.id } }]);
  });

  test("forgets the query when the pane closes", async () => {
    const { user } = setup();
    await user.type(input(), "pane");
    expect(useSearchState.getState().query).toBe("pane");

    clientState().focus("other-pane");

    expect(useSearchState.getState().query).toBe("");
  });

  test("forgets the query after a result is chosen", async () => {
    const { user } = setup();
    await user.type(input(), "> test");
    await user.keyboard("{Enter}");

    expect(useSearchState.getState().query).toBe("");
  });

  test("a command chosen in the palette that starts a pick keeps the pane open for it", async () => {
    const { trpc, user } = setup();
    await user.type(input(), "> test pick");
    await screen.findByRole("option", { name: /Test pick/ });
    await user.keyboard("{Enter}");

    expect(useSearchState.getState().picking?.request).toEqual({ kind: "file" });
    expect(trpc.sent.some((call) => call.path === "pane.close")).toBe(false);
  });

  test("a command chosen in the palette that re-scopes the pane keeps it open", async () => {
    const { trpc, user } = setup();
    await user.type(input(), "> test scope");
    await screen.findByRole("option", { name: /Test scope/ });
    await user.keyboard("{Enter}");

    expect(useSearchState.getState().kind).toBe("file");
    expect(trpc.sent.some((call) => call.path === "pane.close")).toBe(false);
  });

  test("Enter on a pick answers the asker and leaves the pane open for the next pick", async () => {
    const { trpc, user } = setup();
    const session = useSearchState.getState().beginSession();
    const first = useSearchState.getState().startPick(session, { kind: "file" });
    await user.type(await screen.findByRole("textbox", { name: "Search file" }), "a");
    await screen.findByRole("option", { name: /a\.ts/ });
    await user.keyboard("{Enter}");

    expect((await first)?.title).toBe("a.ts");
    expect(trpc.sent.some((call) => call.path === "pane.close")).toBe(false);

    void useSearchState.getState().startPick(session, { kind: "file" });
    await waitFor(() => expect(useSearchState.getState().query).toBe(""));
    expect(trpc.sent.some((call) => call.path === "pane.close")).toBe(false);
  });

  test("Escape in a later pick answers it null, ends the session and closes the pane once", async () => {
    const { trpc, user } = setup();
    const session = useSearchState.getState().beginSession();
    void useSearchState.getState().startPick(session, { kind: "file" });
    await user.type(await screen.findByRole("textbox", { name: "Search file" }), "a");
    await screen.findByRole("option", { name: /a\.ts/ });
    await user.keyboard("{Enter}");
    const second = useSearchState.getState().startPick(session, { kind: "file" });
    await user.keyboard("{Escape}");

    expect(await second).toBeNull();
    expect(useSearchState.getState().session).toBeNull();
    expect(trpc.sent.filter((call) => call.path === "pane.close")).toHaveLength(1);
    expect(await useSearchState.getState().startPick(session, { kind: "file" })).toBeNull();
  });

  test("another pane taking focus during a pick answers it null and closes the pane", async () => {
    const { trpc } = setup();
    const session = useSearchState.getState().beginSession();
    const chosen = useSearchState.getState().startPick(session, { kind: "file" });

    clientState().focus("other-pane");

    expect(await chosen).toBeNull();
    expect(trpc.sent.filter((call) => call.path === "pane.close")).toHaveLength(1);
    expect(useSearchState.getState().session).toBeNull();
  });

  test("stays open until it has held focus", () => {
    const { trpc } = setup("other-pane");
    clientState().focus("third-pane");
    expect(trpc.sent.some((call) => call.path === "pane.close")).toBe(false);
  });
});
