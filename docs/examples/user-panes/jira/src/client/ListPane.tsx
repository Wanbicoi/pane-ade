import {
  Button,
  ColumnResizeHandle,
  clientState,
  Icon,
  Input,
  ListItemButton,
  ResizableTable,
} from "@pane-ade/ui";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { COLUMN_LABEL, type ColumnName, DEFAULT_COLUMNS } from "../shared/columns.ts";
import type { IssueSummary } from "../shared/methods.ts";
import { absent, api, errorMessage } from "./api.ts";
import { openIssue } from "./open-issue.ts";
import { QueryPicker } from "./QueryPicker.tsx";
import { useSavedQueries } from "./saved-queries.ts";

/** What the results area shows. Loaded pages accumulate under `issues`; `columns` is the run's. */
type Results =
  | { state: "idle" }
  | {
      state: "loading";
      jql: string;
      columns: readonly ColumnName[];
      issues: readonly IssueSummary[];
    }
  | { state: "error"; jql: string; columns: readonly ColumnName[]; message: string }
  | {
      state: "ready";
      jql: string;
      columns: readonly ColumnName[];
      issues: readonly IssueSummary[];
      nextPageToken: string | undefined;
      /** When the first page arrived, for the count line. */
      loadedAt: number;
    };

const issuesOf = (results: Results): readonly IssueSummary[] =>
  "issues" in results ? results.issues : [];

/** What a list pane shows, by pane id. */
interface ListMemory {
  jql: string;
  /** The saved query's name; undefined for typed JQL. */
  name: string | undefined;
  results: Results;
  total: number | undefined;
}

// The shell remounts a pane's view when the layout splits beside it, which drops React state. The
// shell keeping views mounted across layout changes would fix that for every pane, but it is a
// kernel change the user chose to leave for later. Until then the list keeps its query and
// settled results here, by pane id; a remount restores them and a page reload starts empty.
// TODO: remove when the shell keeps a pane's view mounted across layout changes.
const memory = new Map<string, ListMemory>();

/** Keep one list's state, and drop the state of lists whose pane has closed. */
function remember(paneId: string, entry: ListMemory): void {
  const open = new Set(clientState().panes.map((pane) => pane.id));
  for (const id of memory.keys()) if (!open.has(id)) memory.delete(id);
  memory.set(paneId, entry);
}

/**
 * Run a JQL search and page through it, and ask Jira about how many issues it matches. Only the
 * latest run may write the results.
 */
function useSearch(initial: Results, initialTotal: number | undefined) {
  const [results, setResults] = useState<Results>(initial);
  const [total, setTotal] = useState<number | undefined>(initialTotal);
  const latest = useRef(0);

  useEffect(
    () => () => {
      latest.current = -1;
    },
    [],
  );

  const run = (jql: string, columns: readonly ColumnName[], pageToken?: string) => {
    latest.current += 1;
    const mine = latest.current;
    setResults((current) => ({
      state: "loading",
      jql,
      columns,
      issues: pageToken === undefined ? [] : issuesOf(current),
    }));
    if (pageToken === undefined) {
      setTotal(undefined);
      api.call("count", { jql }).then(
        ({ count }) => {
          if (latest.current === mine) setTotal(count);
        },
        // The count is an estimate beside the results: without it the line shows what is loaded,
        // and the search itself reports a bad query or a missing token.
        () => undefined,
      );
    }
    api.call("search", pageToken === undefined ? { jql } : { jql, pageToken }).then(
      (page) => {
        if (latest.current !== mine) return;
        const arrivedAt = Date.now();
        setResults((current) => ({
          state: "ready",
          jql,
          columns,
          issues: [...(pageToken === undefined ? [] : issuesOf(current)), ...page.issues],
          nextPageToken: absent(page.nextPageToken),
          // A later page keeps the time the list first loaded.
          loadedAt:
            current.state === "ready" && pageToken !== undefined ? current.loadedAt : arrivedAt,
        }));
      },
      (cause: unknown) => {
        if (latest.current !== mine) return;
        setResults({ state: "error", jql, columns, message: errorMessage(cause) });
      },
    );
  };

  return { results, total, run };
}

/** One issue's cell in one column. */
function Cell({ column, issue }: { column: ColumnName; issue: IssueSummary }): ReactElement {
  switch (column) {
    case "summary":
      return (
        <td data-pane-ade-slot="jira-summary" title={issue.summary}>
          {issue.summary}
        </td>
      );
    case "status":
      return <td>{issue.status}</td>;
    case "type":
      return <td>{issue.issueType}</td>;
    case "priority":
      return <td>{absent(issue.priority) ?? ""}</td>;
    case "assignee":
      return <td>{absent(issue.assignee) ?? ""}</td>;
    case "updated": {
      const updated = new Date(issue.updated);
      return <td title={updated.toLocaleString()}>{updated.toLocaleDateString()}</td>;
    }
    default: {
      const unreachable: never = column;
      return unreachable;
    }
  }
}

/** How many issues are loaded, about how many match, and when the list loaded. */
function CountLine({ results, total }: { results: Results; total: number | undefined }) {
  if (results.state !== "ready") return null;
  const shown = results.issues.length;
  const totalSuffix = total !== undefined && total > shown ? ` of ~${total}` : "";
  const time = new Date(results.loadedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <p data-pane-ade-slot="jira-count">
      {shown}
      {totalSuffix} {shown === 1 && totalSuffix === "" ? "issue" : "issues"} · loaded {time}
    </p>
  );
}

interface ResultRowsProps {
  results: Results;
  paneId: string;
  onMore: (jql: string, columns: readonly ColumnName[], pageToken: string) => void;
}

function ResultRows({ results, paneId, onMore }: ResultRowsProps): ReactElement {
  if (results.state === "idle") {
    return (
      <p data-pane-ade-slot="jira-empty">
        Choose a saved query, or type JQL, in the query menu above.
      </p>
    );
  }
  if (results.state === "error") {
    return (
      <p role="alert" data-pane-ade-slot="jira-error">
        {results.message}
      </p>
    );
  }
  if (results.state === "loading" && results.issues.length === 0) {
    return <p data-pane-ade-slot="jira-loading">Loading…</p>;
  }
  if (results.issues.length === 0) {
    return <p data-pane-ade-slot="jira-empty">No issues match.</p>;
  }
  return (
    <>
      <ResizableTable data-pane-ade-slot="jira-rows">
        <thead>
          <tr>
            <th>
              Key
              <ColumnResizeHandle />
            </th>
            {results.columns.map((column) => (
              <th key={column}>
                {COLUMN_LABEL[column]}
                <ColumnResizeHandle />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.issues.map((issue) => (
            <tr key={issue.key}>
              <td data-pane-ade-slot="jira-row-open">
                {/* The key's button covers its row, styled in jira.css (./docs/examples/user-panes/jira/jira.css:84), so a click anywhere opens it. */}
                <ListItemButton
                  title={issue.summary}
                  onClick={(event) =>
                    openIssue(issue.key, {
                      paneId,
                      how: event.ctrlKey || event.metaKey ? "split" : "beside",
                    })
                  }
                  onAuxClick={(event) => {
                    if (event.button === 1) openIssue(issue.key, { paneId, how: "split" });
                  }}
                >
                  <span data-pane-ade-slot="jira-key">{issue.key}</span>
                </ListItemButton>
              </td>
              {results.columns.map((column) => (
                <Cell key={column} column={column} issue={issue} />
              ))}
            </tr>
          ))}
        </tbody>
      </ResizableTable>
      {results.state === "ready" && results.nextPageToken !== undefined ? (
        <Button
          type="button"
          onClick={() => onMore(results.jql, results.columns, results.nextPageToken ?? "")}
        >
          Load more
        </Button>
      ) : null}
      {results.state === "loading" ? <p data-pane-ade-slot="jira-loading">Loading…</p> : null}
    </>
  );
}

export interface ListPaneProps {
  paneId: string;
}

/** The list view: a query menu with refresh, a count line, and the issues the search returns. */
export function ListPane({ paneId }: ListPaneProps): ReactElement {
  const [remembered] = useState(() => memory.get(paneId));
  const [jql, setJql] = useState(remembered?.jql ?? "");
  const [name, setName] = useState<string | undefined>(remembered?.name);
  const [editing, setEditing] = useState(false);
  const { results, total, run } = useSearch(
    remembered?.results ?? { state: "idle" },
    remembered?.total,
  );
  const saved = useSavedQueries();
  const defaultColumns = saved.state === "ready" ? saved.list.columns : DEFAULT_COLUMNS;

  // A search still loading when the view unmounts loses its answer, so only a settled one is kept.
  useEffect(() => {
    if (results.state !== "loading") remember(paneId, { jql, name, results, total });
  }, [paneId, jql, name, results, total]);

  // A saved query shows its name and its own columns; typed JQL shows itself and the defaults.
  const runQuery = (
    text: string,
    columns: readonly ColumnName[],
    queryName: string | undefined,
  ) => {
    const trimmed = text.trim();
    if (trimmed === "") return;
    setJql(trimmed);
    setName(queryName);
    run(trimmed, columns);
  };

  return (
    <div data-pane-ade-slot="jira-list-pane">
      <div data-pane-ade-slot="jira-toolbar">
        <QueryPicker
          saved={saved}
          current={name ?? (jql === "" ? undefined : jql)}
          onChoose={(query) => {
            setEditing(false);
            runQuery(query.jql, query.columns, query.name);
          }}
          onRunJql={(text) => runQuery(text, defaultColumns, undefined)}
          onEditJql={() => setEditing(true)}
        />
        <Button
          type="button"
          aria-label="Refresh"
          title="Refresh"
          disabled={results.state === "idle" || results.state === "loading"}
          onClick={() => {
            if (results.state !== "idle") run(results.jql, results.columns);
          }}
        >
          <Icon name="refresh-cw" />
        </Button>
      </div>
      {editing ? (
        <form
          data-pane-ade-slot="jira-form"
          onSubmit={(event) => {
            event.preventDefault();
            runQuery(jql, defaultColumns, undefined);
          }}
        >
          <Input
            aria-label="JQL"
            placeholder="project = PROJ AND status = Open"
            value={jql}
            onChange={(event) => setJql(event.target.value)}
          />
          <Button type="submit" variant="primary">
            Run
          </Button>
          <Button type="button" onClick={() => setEditing(false)}>
            Done
          </Button>
        </form>
      ) : null}
      <CountLine results={results} total={total} />
      <ResultRows
        results={results}
        paneId={paneId}
        onMore={(text, columns, token) => run(text, columns, token)}
      />
    </div>
  );
}
