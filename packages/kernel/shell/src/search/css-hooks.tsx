import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { type Pane, seedClientState, seedStore } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { SearchPane } from "./SearchPane.tsx";
import { SearchPaneView } from "./SearchPaneView.tsx";
import { SearchPreviewView } from "./SearchPreviewView.tsx";
import { useSearchState } from "./state.ts";
import { useSearchPane } from "./useSearchPane.ts";

const NOW = 1_700_000_000_000;

function pane(id: string, type: string, surfaceId = "w1"): Pane {
  return {
    id,
    surfaceId,
    type,
    config: {},
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const THIS_PANE = pane("search", "search");

const seed = (state: { query?: string; picking?: { kind: string } }) => () => {
  seedStore(useSearchState, {
    query: state.query ?? "",
    picking: state.picking ? { request: state.picking, resolve: () => {} } : null,
  });
  seedClientState({
    panes: [pane("p1", "workspaces")],
    surfacePanes: [pane("p2", "workspaces", "f_1")],
    surfaces: {
      w1: { id: "w1", kind: "workspace", root: null },
      f_1: { id: "f_1", kind: "float", root: null, dx: 0, dy: 0, width: 560, height: 360, z: 1 },
    },
  });
};

// A query that finds `theme.try`, with a keymap that binds it, so its row shows a key.
const seedWithKeymap = (query: string) => () => {
  seed({ query })();
  seedClientState({
    config: {
      keymap: {
        leader: " ",
        timeoutMs: 5000,
        bindings: { "<leader> t": { command: "theme.try" } },
      },
      sections: {},
    },
  });
};

/*
 * NOTE: The docs render static markup, so effects never run and no request can be in
 * flight. Seed the loading state on the real model instead of growing a
 * production prop only the docs would pass.
 */
function LoadingSearchPane(): ReactElement {
  const model = useSearchPane(THIS_PANE);
  return <SearchPaneView model={{ ...model, loading: true, status: "loading" }} />;
}

export const searchCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "search",
    title: "Empty query",
    about:
      "Commands and workspaces. `search-kind-dot` carries `data-kind` (command, workspace, pane or file); " +
      "the selected row has `aria-selected` set to true; `search-count` shows once there are results; " +
      "`search-shortcut` wraps the key that runs a row's command, flush to the row's right edge.",
    seed: seed({}),
    render: () => <SearchPane pane={THIS_PANE} />,
  },
  {
    kind: "pane",
    name: "search",
    title: "Query matching panes",
    about: "A floating pane carries a badge.",
    seed: seed({ query: "workspaces" }),
    render: () => <SearchPane pane={THIS_PANE} />,
  },
  {
    kind: "pane",
    name: "search",
    title: "Command with a key",
    about: "A command row shows the key that runs it, flush to the row's right edge.",
    seed: seedWithKeymap("try"),
    render: () => <SearchPane pane={THIS_PANE} />,
  },
  {
    kind: "pane",
    name: "search",
    title: "No matches",
    about: "The `@` prefix searches files only; with nothing typed after it nothing matches.",
    seed: seed({ query: "@" }),
    render: () => <SearchPane pane={THIS_PANE} />,
  },
  {
    kind: "pane",
    name: "search",
    title: "Pick",
    about:
      "Opened by a pane that asks the user to choose a result; the footer shows the shorter key hints.",
    seed: seed({ picking: { kind: "notes" } }),
    render: () => <SearchPane pane={THIS_PANE} />,
  },
  {
    kind: "pane",
    name: "search",
    title: "Pick while results load",
    about: "`search-loading` shows next to the count until the results arrive.",
    seed: seed({ picking: { kind: "notes" } }),
    render: () => <LoadingSearchPane />,
  },
  {
    kind: "pane",
    name: "search",
    title: "Preview",
    about:
      "The lower half shows the selected file; `search-preview-line` carries `data-marked` on the matched line, " +
      "and `search-preview-token` carries `data-token` (`comment`, `keyword`, `string`, `number`, `type`, `function`, `property`, `tag`, `punctuation`, `meta`) on each coloured run. " +
      "`search-pane` is a flex column, so a theme moves the preview, bar, results and footer with `order`.",
    seed: seed({}),
    render: () => (
      <SearchPreviewView
        model={{
          status: "ready",
          marked: 2,
          lines: [
            {
              number: 1,
              text: "const a = 1;",
              runs: [
                { text: "const", token: "keyword" },
                { text: " a = " },
                { text: "1", token: "number" },
                { text: ";", token: "punctuation" },
              ],
            },
            { number: 2, text: "const b = a + 1;" },
            { number: 3, text: "export { a, b };" },
          ],
        }}
      />
    ),
  },
];
