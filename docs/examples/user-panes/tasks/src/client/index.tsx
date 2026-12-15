import type { ClientContext, ClientManifest, PaneView } from "@pane-ade/sdk/client";
import {
  clientState,
  reportError,
  shellWorkspaceId,
  subscribeClient,
  workbench,
} from "@pane-ade/ui";
import { z } from "zod";
import { manifest } from "../shared/index.ts";
import { refreshAvailable, refreshRuns } from "./refresh.ts";
import { TASKS_SEARCH_KIND, tasksSearchProvider } from "./search-provider.ts";
import { TasksPane } from "./TasksPane.tsx";

const tasksView: PaneView = {
  icon: "list-checks",
  title: () => "tasks",
  View: () => <TasksPane />,
};

function browseTasks(): void {
  refreshAvailable();
  workbench.runCommand("search.open", { kind: TASKS_SEARCH_KIND });
}

// The pane lists runs; what can run is configuration (`tasks.sources`)
// and shows in search. The runs list reloads when a terminal starts or exits,
// when panes change, and when the active workspace changes.
const client: ClientManifest = {
  ...manifest,
  requires: ["terminal"],
  views: { tasks: tasksView },
  commandHandlers: {
    "pane.newTasks": () => {
      workbench
        .open({ target: { kind: "pane", type: "tasks" }, duplicate: true })
        .catch((error: unknown) => reportError(error, { source: "pane.newTasks" }));
    },
    "tasks.run": browseTasks,
  },
  searchProviders: [tasksSearchProvider],
  activate(ctx: ClientContext) {
    const reload = (): void => {
      refreshRuns();
    };
    ctx.onSnapshot(() => {
      refreshRuns();
      refreshAvailable();
    });
    ctx.onPanesChanged(reload);
    ctx.onPush("tasks.changed", z.object({}), reload);
    let active = shellWorkspaceId(clientState());
    const unsubscribe = subscribeClient((state) => {
      const current = shellWorkspaceId(state);
      if (current === active) return;
      active = current;
      refreshRuns();
      refreshAvailable();
    });
    ctx.onDispose(unsubscribe);
  },
};

export default client;
