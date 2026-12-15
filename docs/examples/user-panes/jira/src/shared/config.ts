import { z } from "zod";
import { columnList, DEFAULT_COLUMNS } from "./columns.ts";
import { DETAIL_FIELD_LABEL, DETAIL_FIELD_NAMES } from "./detail-fields.ts";

const savedQuery = z.strictObject({
  name: z.string().min(1).max(100).meta({
    description: "The name the list view shows and searches for this query.",
  }),
  jql: z.string().min(1).max(4000).meta({
    description: "The JQL the query runs when chosen.",
  }),
  columns: columnList.optional().meta({
    description:
      "The table columns this query shows, in order: summary, status, type, priority, assignee, updated. Unset uses the top-level columns.",
  }),
});

// The pane's own config, in its `pane-ade.json`. baseUrl and email are optional so that a pane with
// no file still loads; the pane reports the missing fields when it is used. The token is never in
// this file.
export const jiraConfigSchema = z
  .strictObject({
    baseUrl: z.url().optional().meta({
      description:
        "Your Jira Cloud site, such as https://your-site.atlassian.net. Required before the pane can read Jira.",
    }),
    email: z.email().optional().meta({
      description:
        "The Atlassian account the API token belongs to. Required before the pane can read Jira.",
    }),
    apiTokenEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .default("JIRA_API_TOKEN")
      .meta({
        description:
          "Name of the environment variable that holds the API token. The token is read from the environment, so it stays out of the config folder.",
      }),
    maxResults: z.number().int().min(1).max(100).default(50).meta({
      description: "Issues per page of a search. Load more fetches the next page.",
    }),
    columns: columnList.default([...DEFAULT_COLUMNS]).meta({
      description:
        "The table columns of the list view, in order: summary, status, type, priority, assignee, updated. The issue key is always first. A custom JQL search and any saved query without its own columns use these.",
    }),
    savedQueries: z.array(savedQuery).max(200).default([]).meta({
      description:
        "JQL queries the list view offers. The list view filters them by name or text as you type.",
    }),
    detailFields: z
      .array(z.enum(DETAIL_FIELD_NAMES))
      .max(DETAIL_FIELD_NAMES.length)
      .refine((names) => new Set(names).size === names.length, "must not repeat a field")
      .default([])
      .meta({
        description:
          "Optional ticket fields the detail view shows, in the order written: labels, components, fixVersions, resolution, duedate, environment, timetracking, watches, votes. Empty shows only the standard fields and the parent, sub-task and issue links.",
      }),
    customFields: z
      .array(
        z.strictObject({
          id: z
            .string()
            .regex(/^customfield_\d+$/, "a Jira custom field id such as customfield_10014")
            .meta({ description: "The Jira id of the custom field, such as customfield_10014." }),
          label: z.string().min(1).max(64).meta({
            description: "The name the detail view shows for this field.",
          }),
        }),
      )
      .max(20)
      .refine(
        (fields) => new Set(fields.map((field) => field.id)).size === fields.length,
        "must not repeat a custom field id",
      )
      .refine(
        (fields) =>
          new Set([...Object.values(DETAIL_FIELD_LABEL), ...fields.map((field) => field.label)])
            .size ===
          Object.values(DETAIL_FIELD_LABEL).length + fields.length,
        "must not repeat a label or name a built-in field's label",
      )
      .default([])
      .meta({
        description:
          "Custom fields the detail view shows after the optional fields, in the order written. Jira names them only by id, so each gets a label here.",
      }),
  })
  .prefault({})
  .meta({ description: "The Jira pane: which Jira Cloud site to read and how to sign in." });

export type JiraConfig = z.infer<typeof jiraConfigSchema>;
