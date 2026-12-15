import { afterEach, describe, expect, test } from "bun:test";
import type { SearchResult } from "@pane-ade/sdk/client";
import { cleanup, render, within } from "@testing-library/react";
import { createRef } from "react";
import { SearchPaneView } from "./SearchPaneView.tsx";
import type { SearchPaneModel } from "./useSearchPane.ts";

afterEach(cleanup);

function model(results: SearchResult[]): SearchPaneModel {
  return {
    query: "x",
    scoped: null,
    picking: null,
    scopes: [],
    scopeFilter: "mixed",
    showHidden: false,
    within: null,
    shortcuts: {},
    placeholder: "search everything…",
    ariaLabel: "Search everything",
    status: "ready",
    emptyHint: "",
    results,
    active: 0,
    loading: false,
    partial: false,
    inputRef: createRef<HTMLInputElement>(),
    listRef: createRef<HTMLUListElement>(),
    onChange: () => {},
    onKeyDown: () => {},
    onSelect: () => {},
    onAccept: () => {},
  };
}

const RESULT: SearchResult = {
  key: "command:test.command",
  kind: "command",
  title: "Test command",
  subtitle: "test.command",
  shortcut: "<leader> x",
  score: 1,
  run: () => {},
};

describe("the search result row", () => {
  test("shows the key that runs the command as the row's last content", () => {
    const { container } = render(<SearchPaneView model={model([RESULT])} />);
    const row = within(container).getByRole("option");
    expect(within(row).getByText("<leader> x")).toBeTruthy();
    expect(row.lastElementChild?.textContent).toBe("<leader> x");
  });

  test("shows no key when the command has none", () => {
    const { container } = render(
      <SearchPaneView model={model([{ ...RESULT, shortcut: undefined }])} />,
    );
    const row = within(container).getByRole("option");
    expect(within(row).queryByText("<leader> x")).toBeNull();
  });
});
