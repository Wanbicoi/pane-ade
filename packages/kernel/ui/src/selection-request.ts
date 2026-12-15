import { selectionActionArgsSchema } from "@pane-ade/core";
import type { SelectionRegistry } from "./selection-registry.ts";

// @unit ui.selection-action Run a selection action, or ask the shell to collect the selection first
// A call that carries a selection (the toolbar's) runs the handler. A call that
// does not (a key binding) is handed to the selection toolbar, which reads the
// focused pane's selection and asks for the note when the action wants one.
export function selectionAction(
  registry: SelectionRegistry,
  commandId: string,
  handler: (args?: Record<string, unknown>) => void,
): (args?: Record<string, unknown>) => void {
  return (args) => {
    if (selectionActionArgsSchema.safeParse(args).success) {
      handler(args);
      return;
    }
    registry.request(commandId);
  };
}
