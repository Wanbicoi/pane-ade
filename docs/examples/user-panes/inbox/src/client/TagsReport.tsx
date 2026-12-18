import { Badge, Icon, List } from "@pane-ade/ui";
import { useState } from "react";
import { EntryRow } from "./EntryRow.tsx";
import { api, listEntries, listTags, useLive } from "./use-inbox.ts";

const loadReport = () => api.call("tagReport");

/** Counts per tag; a click expands the tag's entries in place, where each can be edited. */
export function TagsReport() {
  const report = useLive(loadReport).data;
  const entries = useLive(listEntries).data;
  const tags = useLive(listTags).data;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (report === undefined || entries === undefined || tags === undefined) {
    return <p data-pane-ade-slot="inbox-empty">…</p>;
  }
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div data-pane-ade-slot="inbox-report">
      <p data-pane-ade-slot="inbox-summary">
        {report.totalEntries} entries · {report.untaggedEntries} untagged · {report.tags.length}{" "}
        tags
      </p>
      {report.tags.map((row) => {
        const expanded = open.has(row.id);
        const own = entries.filter((entry) => entry.tagIds.includes(row.id));
        return (
          <section key={row.id} data-pane-ade-slot="inbox-report-row" data-open={expanded}>
            <button
              type="button"
              data-pane-ade-slot="inbox-report-head"
              aria-expanded={expanded}
              onClick={() => toggle(row.id)}
            >
              <Icon name={expanded ? "chevron-down" : "chevron-right"} />
              <Badge>{row.name}</Badge>
              <span data-pane-ade-slot="inbox-report-count">{row.entries}</span>
              <span data-pane-ade-slot="inbox-report-last">
                {row.lastUsedAt === null ? "never" : new Date(row.lastUsedAt).toLocaleDateString()}
              </span>
            </button>
            {expanded ? (
              own.length === 0 ? (
                <p data-pane-ade-slot="inbox-empty">No entries use this tag yet.</p>
              ) : (
                <List>
                  {own.map((entry) => (
                    <EntryRow key={entry.id} entry={entry} tags={tags} />
                  ))}
                </List>
              )
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
