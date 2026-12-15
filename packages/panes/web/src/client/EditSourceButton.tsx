import { Button, Icon, workbench } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface EditSourceButtonProps {
  /** The local HTML file the pane shows. */
  path: string;
}

// @unit web.edit-source Open the shown HTML file in the editor beside the page
export function EditSourceButton({ path }: EditSourceButtonProps): ReactElement {
  return (
    // @call ui.run-command Edit the file in the editor view
    <Button
      type="button"
      variant="ghost"
      size="icon"
      title="Open in editor"
      aria-label="Open in editor"
      onClick={() => workbench.runCommand("editor.openFile", { path })}
    >
      <Icon name="pencil" />
    </Button>
  );
}
