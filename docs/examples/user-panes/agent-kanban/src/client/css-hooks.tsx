import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { AddColumnButton } from "./AddColumnButton.tsx";

export const agentKanbanCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "entry",
    name: "agent-kanban",
    title: "Add column",
    about:
      "The `agent-kanban-add-column` button after the last column: a narrow strip as tall as the columns, with a plus icon.",
    render: () => (
      <div data-pane-ade-slot="agent-kanban-columns">
        <AddColumnButton onAdd={() => undefined} />
      </div>
    ),
  },
];
