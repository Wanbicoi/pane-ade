import { List } from "@pane-ade/ui";
import { useRef, useState } from "react";
import type { Entry, Tag } from "../shared/index.ts";
import { EntryEditor } from "./EntryEditor.tsx";
import { EntryRow } from "./EntryRow.tsx";
import { type Filter, FilterBar, NO_FILTER } from "./FilterBar.tsx";
import { api, createTag, fail, listEntries, listTags, useLive } from "./use-inbox.ts";

function matches(entry: Entry, filter: Filter, tags: readonly Tag[]): boolean {
  if ((entry.archivedAt !== null) !== filter.archived) return false;
  if (!filter.tagIds.every((id) => entry.tagIds.includes(id))) return false;
  const query = filter.query.trim().toLowerCase();
  if (query === "") return true;
  const names = tags.filter((tag) => entry.tagIds.includes(tag.id)).map((tag) => tag.name);
  return [entry.body, ...names].some((text) => text.toLowerCase().includes(query));
}

/** Entries newest first (the server sorts by created date descending); the composer is last. */
export function InboxList() {
  const entries = useLive(listEntries).data;
  const tags = useLive(listTags).data;
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const scroller = useRef<HTMLDivElement>(null);
  if (entries === undefined || tags === undefined) return <p data-pane-ade-slot="inbox-empty">…</p>;
  const shown = entries.filter((entry) => matches(entry, filter, tags));
  const archivedCount = entries.filter((entry) => entry.archivedAt !== null).length;
  const filtering = filter.query !== "" || filter.tagIds.length > 0;
  return (
    <div data-pane-ade-slot="inbox-pane">
      <FilterBar filter={filter} tags={tags} archivedCount={archivedCount} onChange={setFilter} />
      {shown.length === 0 ? (
        <p data-pane-ade-slot="inbox-empty">
          {filtering
            ? "No entry matches."
            : filter.archived
              ? "Nothing archived."
              : "Inbox is empty."}
        </p>
      ) : (
        <div data-pane-ade-slot="inbox-entries" ref={scroller}>
          <List>
            {shown.map((entry) => (
              <EntryRow key={entry.id} entry={entry} tags={tags} />
            ))}
          </List>
        </div>
      )}
      <div data-pane-ade-slot="inbox-composer">
        <EntryEditor
          capturable
          tags={tags}
          onCreateTag={createTag}
          onSave={(body, tagIds) =>
            api.call("createEntry", { body, tagIds: [...tagIds] }).then(() => {
              // The newest entry is first: show it, even through the archived or search view.
              setFilter(NO_FILTER);
              scroller.current?.scrollTo({ top: 0 });
            }, fail)
          }
        />
      </div>
    </div>
  );
}
