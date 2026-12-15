import { ColumnResizeHandle, ListItemButton, ResizableTable } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { DetailEntry } from "../shared/methods.ts";
import { useDetailPaneId } from "./detail-pane-id.ts";
import { openIssue } from "./open-issue.ts";

type LinksEntry = Extract<DetailEntry, { kind: "links" }>;

interface RelatedTableProps {
  entry: LinksEntry;
}

/**
 * One group of related issues (parent, sub-tasks or issue links) as a table whose columns resize.
 * A click anywhere on a row opens that issue as a new tab beside this detail.
 */
function RelatedTable({ entry }: RelatedTableProps): ReactElement {
  const paneId = useDetailPaneId();
  // Only issue links say how they relate; a parent or sub-task row has no relation.
  const withRelation = entry.links.some((link) => link.relation !== null);
  return (
    <section data-pane-ade-slot="jira-related">
      <h3>
        {entry.label} ({entry.links.length})
      </h3>
      <ResizableTable data-pane-ade-slot="jira-rows">
        <thead>
          <tr>
            {withRelation ? (
              <th>
                Relation
                <ColumnResizeHandle />
              </th>
            ) : null}
            <th>
              Key
              <ColumnResizeHandle />
            </th>
            <th>
              Summary
              <ColumnResizeHandle />
            </th>
            <th>
              Status
              <ColumnResizeHandle />
            </th>
          </tr>
        </thead>
        <tbody>
          {entry.links.map((link) => (
            <tr key={`${link.relation ?? ""}:${link.key}`}>
              {withRelation ? <td>{link.relation ?? ""}</td> : null}
              <td data-pane-ade-slot="jira-row-open">
                <ListItemButton
                  title={link.summary}
                  onClick={() => openIssue(link.key, { paneId, how: "tab" })}
                >
                  <span data-pane-ade-slot="jira-key">{link.key}</span>
                </ListItemButton>
              </td>
              <td data-pane-ade-slot="jira-summary" title={link.summary}>
                {link.summary}
              </td>
              <td>{link.status ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </ResizableTable>
    </section>
  );
}

export interface RelatedIssuesProps {
  entries: readonly LinksEntry[];
}

/** The parent, the sub-tasks and the issue links of an issue, each as its own table. */
export function RelatedIssues({ entries }: RelatedIssuesProps): ReactElement | null {
  const shown = entries.filter((entry) => entry.links.length > 0);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((entry) => (
        <RelatedTable key={entry.label} entry={entry} />
      ))}
    </>
  );
}
