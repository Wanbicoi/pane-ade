import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/** One todo item, as the server stores and sends it. */
export interface Todo {
  readonly id: string;
  readonly title: string;
  /** When it was finished, as an ISO timestamp; null while it is still to do. */
  readonly completedAt: string | null;
}

// A new pane type with no slot: nothing built-in is replaced. The pane is a
// singleton, so `pane.newTodo` reveals it; `todo.add` asks for a title and adds it.
export const manifest = {
  id: "todo",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    todo: emptyPaneDefinition("todo", { singleton: true }),
  },
  commands: [
    {
      id: "pane.newTodo",
      title: "New todo pane",
      group: "pane",
      keywords: ["todo", "tasks", "checklist"],
    },
    {
      id: "todo.add",
      title: "Add a todo",
      group: "todo",
      keywords: ["todo", "tasks", "checklist"],
    },
  ],
} as const satisfies PaneManifest;
