import { fuzzyScore, type SearchProvider } from "@pane-ade/sdk/client";
import { clientState, shellWorkspaceId } from "@pane-ade/ui";
import { runTask } from "./run-task.ts";
import { useTasksState } from "./state.ts";

export const TASKS_SEARCH_KIND = "tasks";

// Reads the cached listing, which the pane's button refreshes just
// before it opens the search, so ranking stays synchronous. Picking a result
// runs it, or shows the run it already has.
export const tasksSearchProvider: SearchProvider = {
  kind: TASKS_SEARCH_KIND,
  search({ query }) {
    const workspaceId = shellWorkspaceId(clientState()) ?? undefined;
    const { workspaceId: loaded, available } = useTasksState.getState();
    if (workspaceId === undefined || loaded !== workspaceId) return [];
    return available.flatMap((source) =>
      source.tasks.flatMap((task) => {
        const score = query !== "" ? fuzzyScore(query, `${source.source} ${task.name}`) : 100;
        if (score < 0) return [];
        return [
          {
            key: `tasks:${source.source}:${task.name}`,
            title: task.name,
            subtitle: task.detail,
            badge: source.source,
            score,
            run: () => runTask(workspaceId, source.source, task.name),
          },
        ];
      }),
    );
  },
};
