import {
  CONTRACT_VERSION,
  emptyPaneDefinition,
  type PaneDefinition,
  type PaneManifest,
} from "@pane-ade/sdk";
import { z } from "zod";
import { jiraConfigSchema } from "./config.ts";

export { type JiraConfig, jiraConfigSchema } from "./config.ts";

// The detail pane's config names the issue it shows. The key is optional so a pane with no key
// still loads, and the detail view says so.
const detailPaneConfigSchema = z.object({ issueKey: z.string().optional() });

const jiraDetailPane: PaneDefinition<"jira-detail", z.infer<typeof detailPaneConfigSchema>> = {
  type: "jira-detail",
  defaultConfig: {},
  configSchema: detailPaneConfigSchema,
};

// Two pane types: the list (raw JQL and saved queries) and one detail per issue. The detail's
// issue key travels in its pane config, so each issue is its own pane.
export const manifest = {
  id: "jira",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    "jira-list": emptyPaneDefinition("jira-list", {}),
    "jira-detail": jiraDetailPane,
  },
  commands: [
    {
      id: "pane.newJira",
      title: "New Jira list pane",
      group: "pane",
      keywords: ["jira", "jql", "issues", "tickets", "atlassian"],
    },
    {
      id: "jira.openIssue",
      title: "Open a Jira issue",
      group: "jira",
      keywords: ["jira", "issue", "ticket", "key"],
    },
  ],
} as const satisfies PaneManifest;

/** The schema the loader checks the pane's `pane-ade.json` against before the server reads it. */
export const config = jiraConfigSchema;
