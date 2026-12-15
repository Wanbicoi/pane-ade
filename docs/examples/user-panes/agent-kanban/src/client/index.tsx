import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { workbench } from "@pane-ade/ui";
import { manifest } from "../shared/index.ts";
import { BoardView } from "./BoardView.tsx";
import { notifyChanges } from "./change-bus.ts";

// The push carries no data (`{}`): it only says "refetch", so there is nothing to parse.
const anyPayload = { safeParse: (data: unknown) => ({ success: true as const, data }) };

const view: PaneView = { icon: "kanban", title: () => "agent kanban", View: BoardView };

const target = { kind: "pane", type: "agent-kanban" } as const;

const client: ClientManifest = {
  ...manifest,
  views: { "agent-kanban": view },
  commandHandlers: {
    "pane.newAgentKanban": () => void workbench.open({ target }),
  },
  activate(ctx) {
    ctx.onPush("agent-kanban.changed", anyPayload, notifyChanges);
  },
};

export default client;
