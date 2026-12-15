import { Button, Icon, Input } from "@pane-ade/ui";
import { type ReactElement, useId } from "react";

interface FilePathFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
}

// @unit editor.file-path-form Enter a file path in an empty file pane
export function FilePathForm({
  value,
  onChange,
  onSubmit,
  placeholder,
}: FilePathFormProps): ReactElement {
  const inputId = useId();
  return (
    <form
      data-pane-ade-slot="file-open-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label data-pane-ade-slot="visually-hidden" htmlFor={inputId}>
        File path
      </label>
      <Input
        id={inputId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        spellCheck={false}
      />
      <Button type="submit" size="xs" variant="outline">
        <Icon name="file-plus-2" /> open
      </Button>
    </form>
  );
}
