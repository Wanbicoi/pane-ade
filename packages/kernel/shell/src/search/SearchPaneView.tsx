import type { SearchResult } from "@pane-ade/sdk/client";
import { Badge, Icon, Input, List, ListItem } from "@pane-ade/ui";
import type { ReactElement, RefObject } from "react";
import { SearchPreview } from "./SearchPreview.tsx";
import type { SearchStatus } from "./status.ts";
import type { SearchPaneModel } from "./useSearchPane.ts";

interface SearchPaneViewProps {
  model: SearchPaneModel;
}

// @unit client.search-pane-view Render the search bar, results and footer for one model
export function SearchPaneView({ model }: SearchPaneViewProps): ReactElement {
  const {
    query,
    scoped,
    picking,
    scopes,
    scopeFilter,
    showHidden,
    within,
    shortcuts,
    placeholder,
    ariaLabel,
    results,
    active,
    loading,
    partial,
  } = model;
  return (
    <div data-pane-ade-slot="search-pane">
      <div data-pane-ade-slot="search-bar">
        <Icon name="search" />
        <Input
          ref={model.inputRef}
          value={query}
          onChange={(event) => model.onChange(event.target.value)}
          onKeyDown={model.onKeyDown}
          placeholder={placeholder}
          spellCheck={false}
          aria-label={ariaLabel}
        />
        {loading && <span data-pane-ade-slot="search-loading">…</span>}
        {results.length > 0 && (
          <span data-pane-ade-slot="search-count" data-partial={partial ? "true" : undefined}>
            {active + 1}/{results.length}
            {partial ? " partial" : ""}
          </span>
        )}
      </div>

      <div data-pane-ade-slot="search-results">
        <SearchBody
          listRef={model.listRef}
          status={model.status}
          emptyHint={model.emptyHint}
          results={results}
          active={active}
          onSelect={model.onSelect}
          onAccept={model.onAccept}
        />
      </div>

      {/* @call client.search-preview Show the selected file, or that there is none */}
      <SearchPreview target={model.status === "ready" ? results[active]?.preview : undefined} />

      <div data-pane-ade-slot="search-footer">
        {scoped ? (
          <>
            <span>{scoped}</span>
            <span>⏎ run</span>
            <span>esc {query ? "clear" : "close"}</span>
          </>
        ) : picking ? (
          <>
            <span>{picking.request.kind}</span>
            <span>⏎ open</span>
            <span>tab complete</span>
            <span>esc {query ? "clear" : "close"}</span>
          </>
        ) : (
          <>
            <span
              data-pane-ade-slot="search-scope"
              aria-current={scopeFilter === "mixed" || undefined}
            >
              all
            </span>
            {scopes.map(({ prefix, kind }) => (
              <span
                key={kind}
                data-pane-ade-slot="search-scope"
                aria-current={scopeFilter === kind || undefined}
              >
                {prefix} {kind}
              </span>
            ))}
            <span>⏎ run</span>
            <span>⌘⏎ secondary</span>
            <span>←→ scope</span>
            <span data-pane-ade-slot="search-esc">esc {query ? "clear" : "close"}</span>
          </>
        )}
        <span data-pane-ade-slot="search-scope" aria-current={within !== null || undefined}>
          {withKey(shortcuts.within, within === null ? "grep results" : `in ${within} files`)}
        </span>
        <span data-pane-ade-slot="search-scope" aria-current={showHidden || undefined}>
          {withKey(shortcuts.hidden, "hidden")}
        </span>
      </div>
    </div>
  );
}

// A switch's label, led by the key that flips it when the keymap binds one.
function withKey(key: string | undefined, label: string): string {
  return key === undefined ? label : `${key} ${label}`;
}

interface SearchBodyProps {
  listRef: RefObject<HTMLUListElement | null>;
  status: SearchStatus;
  emptyHint: string;
  results: SearchResult[];
  active: number;
  onSelect: (index: number) => void;
  onAccept: (result: SearchResult, secondary: boolean) => void;
}

function SearchBody({
  listRef,
  status,
  emptyHint,
  results,
  active,
  onSelect,
  onAccept,
}: SearchBodyProps) {
  if (status === "error") {
    return (
      <p data-pane-ade-slot="empty-hint" role="alert">
        search failed
      </p>
    );
  }
  if (status === "loading") {
    return <p data-pane-ade-slot="empty-hint">searching…</p>;
  }
  if (status === "empty") {
    return <p data-pane-ade-slot="empty-hint">{emptyHint}</p>;
  }
  return (
    <List ref={listRef} role="listbox">
      {results.map((result, index) => (
        <ResultRow
          key={result.key}
          result={result}
          index={index}
          selected={index === active}
          onSelect={() => onSelect(index)}
          onAccept={(secondary) => onAccept(result, secondary)}
        />
      ))}
    </List>
  );
}

interface ResultRowProps {
  result: SearchResult;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onAccept: (secondary: boolean) => void;
}

function ResultRow({ result, index, selected, onSelect, onAccept }: ResultRowProps) {
  return (
    <ListItem
      data-result-index={index}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onMouseMove={onSelect}
      onClick={() => onAccept(false)}
      onDoubleClick={() => onAccept(true)}
    >
      <span data-pane-ade-slot="search-kind-dot" data-kind={result.kind} />
      {result.icon !== undefined && <Icon name={result.icon} />}
      <span data-pane-ade-slot="search-title">{result.title}</span>
      {result.badge && <Badge>{result.badge}</Badge>}
      {result.subtitle && (
        <span data-pane-ade-slot="search-subtitle" title={result.subtitle}>
          {result.subtitle}
        </span>
      )}
      {result.shortcut && (
        <span data-pane-ade-slot="search-shortcut">
          <Badge>{result.shortcut}</Badge>
        </span>
      )}
    </ListItem>
  );
}
