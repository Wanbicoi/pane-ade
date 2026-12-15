import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuFilterProvider,
  DropdownMenuInput,
  DropdownMenuItem,
  DropdownMenuList,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from "@pane-ade/ui";
import { type ReactElement, useState } from "react";
import type { SavedQuery } from "../shared/methods.ts";
import type { Saved } from "./saved-queries.ts";

interface QueryPickerProps {
  saved: Saved;
  /** What the list shows now: a saved query's name, the JQL it ran; undefined before any run. */
  current: string | undefined;
  onChoose: (query: SavedQuery) => void;
  onRunJql: (jql: string) => void;
  onEditJql: () => void;
}

/** The menu's saved-query rows, or the one line that says why there are none. */
function savedItems(saved: Saved, onChoose: (query: SavedQuery) => void): ReactElement[] {
  if (saved.state === "loading") {
    return [
      <DropdownMenuItem key="loading" disabled>
        Loading saved queries…
      </DropdownMenuItem>,
    ];
  }
  if (saved.state === "error") {
    return [
      <DropdownMenuItem key="error" disabled>
        Saved queries: {saved.message}
      </DropdownMenuItem>,
    ];
  }
  return saved.list.queries.map((query) => (
    <DropdownMenuItem key={query.name} title={query.jql} onClick={() => onChoose(query)}>
      {query.name}
    </DropdownMenuItem>
  ));
}

/**
 * One control for the list's query. The menu filters the saved queries as the user types; typed
 * text also offers itself as JQL (last, so a matching saved query wins Enter), and "Edit JQL"
 * opens the raw query box.
 */
export function QueryPicker({
  saved,
  current,
  onChoose,
  onRunJql,
  onEditJql,
}: QueryPickerProps): ReactElement {
  const [typed, setTyped] = useState("");
  const jql = typed.trim();
  return (
    <DropdownMenuFilterProvider value={typed} onValueChange={setTyped} autoHighlight>
      <DropdownMenu>
        <DropdownMenuTrigger
          data-pane-ade-slot="button"
          data-variant="ghost"
          aria-label={`Query: ${current ?? "none"}`}
          title={current ?? undefined}
        >
          <span data-pane-ade-slot="jira-query-name">{current ?? "Choose a query"}</span>
          <Icon name="chevron-down" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuInput
            placeholder="Search saved queries, or type JQL"
            aria-label="Search saved queries, or type JQL"
          />
          <DropdownMenuList>
            {savedItems(saved, onChoose)}
            {jql === "" ? null : (
              <DropdownMenuItem onClick={() => onRunJql(jql)}>Run as JQL: {jql}</DropdownMenuItem>
            )}
          </DropdownMenuList>
          {jql === "" ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onEditJql}>
                <Icon name="pencil" /> Edit JQL…
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </DropdownMenuFilterProvider>
  );
}
