import { Button, Icon, Input, trpcSend } from "@pane-ade/ui";
import { type ReactElement, useId, useState } from "react";

// @unit media.path-form Open a media file from the pane
// Writes the path through `pane.update` so the kernel owns the
// intent and the pane title follows it.
export function MediaPathForm({
  paneId,
  path,
  placeholder = "/absolute/path/to/file.png",
}: {
  paneId: string;
  path: string | null;
  placeholder?: string;
}): ReactElement {
  // NOTE: The form only renders while the pane has no path, so the initial value is
  // the only thing the prop can say; a new path replaces the form itself.
  const [value, setValue] = useState(path ?? "");
  const inputId = useId();

  return (
    <form
      data-pane-ade-slot="media-open-form"
      onSubmit={(event) => {
        event.preventDefault();
        const next = value.trim();
        // @call server.app-update-pane Point the pane at the file
        if (next) trpcSend("pane.update", { paneId, config: { path: next } });
      }}
    >
      <label data-pane-ade-slot="visually-hidden" htmlFor={inputId}>
        Media file path
      </label>
      <Input
        id={inputId}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        spellCheck={false}
      />
      <Button type="submit" size="xs" variant="outline">
        <Icon name="folder-open" /> open
      </Button>
    </form>
  );
}
