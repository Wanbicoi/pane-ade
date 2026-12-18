import { Badge, Button, Icon, ListItem, Markdown, notify } from "@pane-ade/ui";
import { useState } from "react";
import type { Entry, Tag } from "../shared/index.ts";
import { EntryEditor } from "./EntryEditor.tsx";
import { api, createTag, fail } from "./use-inbox.ts";

interface EntryRowProps {
  entry: Entry;
  tags: readonly Tag[];
}

// Delete is immediate, and the toast offers the undo: the server hands back what it removed.
async function remove(entry: Entry): Promise<void> {
  const removed = await api.call("removeEntry", { id: entry.id });
  notify({
    message: "Entry deleted",
    severity: "info",
    timeoutMs: 8000,
    action: {
      label: "Undo",
      run: () =>
        api
          .call("restoreEntry", { ...removed, tagIds: [...removed.tagIds] })
          .then(() => undefined, fail),
    },
  });
}

/** One entry, rendered; Edit swaps it for the editor. Shared by the inbox and the tags report. */
export function EntryRow({ entry, tags }: EntryRowProps) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <ListItem data-inbox="entry">
        <EntryEditor
          entry={entry}
          tags={tags}
          onCreateTag={createTag}
          onCancel={() => setEditing(false)}
          onSave={(body, tagIds) =>
            api
              .call("updateEntry", { id: entry.id, body, tagIds: [...tagIds] })
              .then(() => setEditing(false), fail)
          }
        />
      </ListItem>
    );
  }
  const own = tags.filter((tag) => entry.tagIds.includes(tag.id));
  return (
    <ListItem data-inbox="entry" data-archived={entry.archivedAt !== null}>
      <div data-pane-ade-slot="inbox-entry-head">
        <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Edit entry"
          onClick={() => setEditing(true)}
        >
          <Icon name="pencil" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={entry.archivedAt === null ? "Archive entry" : "Unarchive entry"}
          title={entry.archivedAt === null ? "Archive (done)" : "Move back to the inbox"}
          aria-pressed={entry.archivedAt !== null}
          onClick={() =>
            void api
              .call("archiveEntry", { id: entry.id, archived: entry.archivedAt === null })
              .catch(fail)
          }
        >
          <Icon name="check" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Delete entry"
          onClick={() => void remove(entry).catch(fail)}
        >
          <Icon name="trash-2" />
        </Button>
      </div>
      <Markdown content={entry.body} path={null} />
      {own.length === 0 ? null : (
        <div data-pane-ade-slot="inbox-tag-chips">
          {own.map((tag) => (
            <Badge key={tag.id}>{tag.name}</Badge>
          ))}
        </div>
      )}
    </ListItem>
  );
}
