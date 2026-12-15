import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { reportError, workbench } from "@pane-ade/ui";
import { z } from "zod";
import { manifest } from "../shared/index.ts";
import { DetailPane } from "./DetailPane.tsx";
import { ListPane } from "./ListPane.tsx";
import { issueKeyArg, linkFrom, openIssue, pickIssue } from "./open-issue.ts";

/** The issue key a detail pane was opened for, from its pane config. */
const detailConfig = z.object({ issueKey: z.string().min(1) });

function issueKeyOf(pane: Pane): string | undefined {
  const parsed = detailConfig.safeParse(pane.config);
  return parsed.success ? parsed.data.issueKey : undefined;
}

const listView: PaneView = {
  icon: "list-checks",
  title: () => "jira",
  View: ({ pane }) => <ListPane paneId={pane.id} />,
};

const detailView: PaneView = {
  icon: "file-text",
  title: (pane) => issueKeyOf(pane) ?? "Jira issue",
  View: ({ pane }) => {
    const key = issueKeyOf(pane);
    if (key === undefined) return <p data-pane-ade-slot="jira-error">This pane names no issue.</p>;
    return <DetailPane key={key} issueKey={key} paneId={pane.id} />;
  },
};

const client: ClientManifest = {
  ...manifest,
  views: { "jira-list": listView, "jira-detail": detailView },
  commandHandlers: {
    "pane.newJira": () => {
      workbench
        .open({ target: { kind: "pane", type: "jira-list" }, duplicate: true })
        .catch((error: unknown) => reportError(error, { source: "pane.newJira" }));
    },
    // A link pattern passes the matched key as `key`; without one, the command asks for a key.
    "jira.openIssue": (args) => {
      const key = issueKeyArg(args);
      if (key !== undefined) {
        openIssue(key, linkFrom(args));
        return;
      }
      pickIssue().catch((error: unknown) => reportError(error, { source: "jira.openIssue" }));
    },
  },
};

// rules: TS-23 exception — the loader imports a pane's client entry as its default export (docs/loader.md); remove when the loader accepts named exports.
export default client;
