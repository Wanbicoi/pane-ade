import { Button, Icon, Markdown, Textarea } from "@pane-ade/ui";
import { useEffect, useRef, useState } from "react";
import type { Entry, Tag } from "../shared/index.ts";
import {
  continueList,
  type Edit,
  fence,
  insertBlock,
  link,
  prefixLines,
  wrap,
} from "./markdown-format.ts";
import { TagPicker } from "./TagPicker.tsx";
import { capture } from "./use-inbox.ts";

interface EntryEditorProps {
  /** The entry being edited; omitted for the composer. */
  entry?: Entry;
  tags: readonly Tag[];
  onSave: (body: string, tagIds: readonly string[]) => Promise<void>;
  onCancel?: () => void;
  onCreateTag: (name: string) => Promise<Tag>;
  /** The composer: the capture command focuses it. */
  capturable?: boolean;
}

interface Action {
  label: string;
  title: string;
  run: (edit: Edit) => Edit;
}

const ACTIONS: readonly Action[] = [
  { label: "B", title: "Bold (Ctrl+B)", run: (e) => wrap(e, "**", "**", "bold") },
  { label: "I", title: "Italic (Ctrl+I)", run: (e) => wrap(e, "*", "*", "italic") },
  { label: "S", title: "Strikethrough", run: (e) => wrap(e, "~~", "~~", "struck") },
  { label: "</>", title: "Inline code", run: (e) => wrap(e, "`", "`", "code") },
  { label: "{ }", title: "Code block", run: fence },
  { label: "H", title: "Heading", run: (e) => prefixLines(e, "# ") },
  { label: "•", title: "Bulleted list", run: (e) => prefixLines(e, "- ") },
  { label: "1.", title: "Numbered list", run: (e) => prefixLines(e, "1. ") },
  { label: "☐", title: "Task list", run: (e) => prefixLines(e, "- [ ] ") },
  { label: "❝", title: "Quote", run: (e) => prefixLines(e, "> ") },
  { label: "—", title: "Horizontal rule", run: (e) => insertBlock(e, "---\n", "---") },
  { label: "Link", title: "Link (Ctrl+K)", run: link },
];

const action = (title: string): Action => {
  const found = ACTIONS.find((candidate) => candidate.title.startsWith(title));
  if (found === undefined) throw new Error(`No toolbar action ${title}`);
  return found;
};
const SHORTCUTS: Readonly<Record<string, Action>> = {
  b: action("Bold"),
  i: action("Italic"),
  k: action("Link"),
};

/** Markdown source with a formatting toolbar, a preview toggle and the entry's tags. */
export function EntryEditor({
  entry,
  tags,
  onSave,
  onCancel,
  onCreateTag,
  capturable,
}: EntryEditorProps) {
  const [body, setBody] = useState(entry?.body ?? "");
  const [tagIds, setTagIds] = useState<readonly string[]>(entry?.tagIds ?? []);
  const [preview, setPreview] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const empty = body.trim() === "";

  // The capture command lands in the composer, whether it was already open or opens now.
  useEffect(() => {
    if (capturable !== true) return;
    const focus = () => {
      capture.pending = false;
      setPreview(false);
      requestAnimationFrame(() => area.current?.focus());
    };
    if (capture.pending) focus();
    capture.listeners.add(focus);
    return () => {
      capture.listeners.delete(focus);
    };
  }, [capturable]);

  const apply = (action: Action) => {
    const node = area.current;
    if (node === null) return;
    const next = action.run({ text: body, start: node.selectionStart, end: node.selectionEnd });
    setBody(next.text);
    // The textarea takes its new value on the next render; the selection can only follow it.
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(next.start, next.end);
    });
  };
  const save = async () => {
    if (empty) return;
    await onSave(body, tagIds);
    if (entry === undefined) {
      setBody("");
      setTagIds([]);
      setPreview(false);
    }
  };

  return (
    <div data-pane-ade-slot="inbox-editor">
      <div data-pane-ade-slot="inbox-toolbar" role="toolbar" aria-label="Formatting">
        {ACTIONS.map((action) => (
          <Button
            key={action.title}
            type="button"
            variant="ghost"
            data-inbox="format"
            title={action.title}
            aria-label={action.title}
            disabled={preview}
            onClick={() => apply(action)}
          >
            {action.label}
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          data-inbox="preview"
          aria-pressed={preview}
          title={preview ? "Back to editing" : "Preview"}
          aria-label={preview ? "Back to editing" : "Preview"}
          onClick={() => setPreview(!preview)}
        >
          <Icon name={preview ? "pencil" : "eye"} />
        </Button>
      </div>
      {preview ? (
        <div data-pane-ade-slot="inbox-preview">
          {empty ? <p data-pane-ade-slot="inbox-empty">Nothing to preview.</p> : null}
          <Markdown content={body} path={null} />
        </div>
      ) : (
        <Textarea
          ref={area}
          autoGrow
          maxRows={10}
          aria-label="Entry (markdown)"
          placeholder="Write markdown…  (Ctrl+Enter saves)"
          value={body}
          rows={entry === undefined ? 2 : 4}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
              const node = event.currentTarget;
              const next = continueList({
                text: body,
                start: node.selectionStart,
                end: node.selectionEnd,
              });
              if (next === null) return;
              event.preventDefault();
              setBody(next.text);
              requestAnimationFrame(() => node.setSelectionRange(next.start, next.end));
              return;
            }
            if (!event.ctrlKey && !event.metaKey) return;
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
              return;
            }
            const action = SHORTCUTS[event.key.toLowerCase()];
            if (action === undefined) return;
            event.preventDefault();
            apply(action);
          }}
        />
      )}
      <div data-pane-ade-slot="inbox-editor-bar">
        <TagPicker
          tags={tags}
          selected={tagIds}
          onChange={setTagIds}
          onCreate={onCreateTag}
          up={entry === undefined}
        />
        <Button type="button" variant="primary" disabled={empty} onClick={() => void save()}>
          {entry === undefined ? "Add" : "Save"}
        </Button>
        {onCancel === undefined ? null : (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
