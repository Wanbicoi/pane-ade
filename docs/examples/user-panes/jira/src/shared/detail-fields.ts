/** The links to other issues. Every detail view shows them, so they are not in the config list. */
export const ALWAYS_SHOWN = ["parent", "subtasks", "issueLinks"] as const;

/**
 * The optional fields a detail view can show. The config names them; the server requests the
 * Jira field each one reads and formats it; the view shows the entries it gets, in config order.
 */
export const DETAIL_FIELD_NAMES = [
  "labels",
  "components",
  "fixVersions",
  "resolution",
  "duedate",
  "environment",
  "timetracking",
  "watches",
  "votes",
] as const;

export type DetailFieldName = (typeof ALWAYS_SHOWN)[number] | (typeof DETAIL_FIELD_NAMES)[number];

/** The Jira field id each name reads. Most names are the Jira id; `issueLinks` is `issuelinks`. */
export const JIRA_FIELD_ID: Record<DetailFieldName, string> = {
  labels: "labels",
  components: "components",
  fixVersions: "fixVersions",
  parent: "parent",
  subtasks: "subtasks",
  issueLinks: "issuelinks",
  resolution: "resolution",
  duedate: "duedate",
  environment: "environment",
  timetracking: "timetracking",
  watches: "watches",
  votes: "votes",
};

/** The label the view shows for each name. */
export const DETAIL_FIELD_LABEL: Record<DetailFieldName, string> = {
  labels: "Labels",
  components: "Components",
  fixVersions: "Fix versions",
  parent: "Parent",
  subtasks: "Sub-tasks",
  issueLinks: "Issue links",
  resolution: "Resolution",
  duedate: "Due",
  environment: "Environment",
  timetracking: "Time",
  watches: "Watchers",
  votes: "Votes",
};
