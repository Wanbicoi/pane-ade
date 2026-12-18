import { Button, Textarea } from "@pane-ade/ui";
import { type ReactElement, useId, useState } from "react";

interface Props {
  /** The action the note is for, as its toolbar button says it. */
  title: string;
  /** Where the selection came from, shown so the user sees what the note is about. */
  cite: string;
  placeholder: string | undefined;
  actions: readonly { id: string; label: string }[];
  onSubmit(action: string, note: string): void;
  onCancel(): void;
}

// @unit client.selection-note Ask for a note on the selection, with one button per action
// Mod+Enter runs the first action and Escape cancels, so a keyboard user never
// leaves the box. The note may be empty.
export function SelectionNote({
  title,
  cite,
  placeholder,
  actions,
  onSubmit,
  onCancel,
}: Props): ReactElement {
  const [note, setNote] = useState("");
  const labelId = useId();
  const first = actions[0];
  return (
    <div data-pane-ade-slot="selection-note">
      <div data-pane-ade-slot="selection-note-head" id={labelId}>
        <span>{title}</span>
        <span data-pane-ade-slot="selection-note-cite">{cite}</span>
      </div>
      <Textarea
        data-pane-ade-slot="selection-note-text"
        aria-labelledby={labelId}
        placeholder={placeholder}
        value={note}
        rows={3}
        // The note box opens on a press or a key binding; either way the user writes next.
        // biome-ignore lint/a11y/noAutofocus: the box exists only to take this text.
        autoFocus
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && first) {
            event.preventDefault();
            onSubmit(first.id, note);
          }
        }}
      />
      <div data-pane-ade-slot="selection-note-actions">
        {actions.map((action, index) => (
          <Button
            key={action.id}
            variant={index === 0 ? "primary" : "secondary"}
            size="xs"
            onClick={() => onSubmit(action.id, note)}
          >
            {action.label}
          </Button>
        ))}
        <Button variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
