import { z } from "@pane-ade/sdk/server";
import { columnList } from "./columns.ts";

/*
 * One schema per server method. The host checks every call against this map before it reaches
 * the pane's process, the server reuses the same schemas to type its handlers, and the client
 * imports `typeof methods` (type only) to type `paneClient`.
 */
const issueKey = z.string().regex(/^[A-Z][A-Z0-9_]*-\d+$/, "an issue key such as PROJ-123");

const issueSummary = z.object({
  key: z.string(),
  summary: z.string(),
  status: z.string(),
  issueType: z.string(),
  priority: z.string().nullable(),
  assignee: z.string().nullable(),
  updated: z.string(),
});

const attachment = z.object({
  id: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  /** When it was attached, as Jira writes the time; null when Jira omits it. */
  created: z.string().nullable(),
  /** Who attached it; null when Jira omits it. */
  author: z.string().nullable(),
});

const issueLink = z.object({
  key: z.string(),
  summary: z.string(),
  /** The linked issue's status, such as `Done`. */
  status: z.string().nullable(),
  /** How this issue relates to the linked one, such as `blocks`; null for a parent or sub-task. */
  relation: z.string().nullable(),
});

// One optional field, already formatted for the view. The kind says which component shows it.
const detailEntry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), label: z.string(), value: z.string() }),
  z.object({ kind: z.literal("markdown"), label: z.string(), value: z.string() }),
  z.object({ kind: z.literal("tags"), label: z.string(), values: z.array(z.string()) }),
  z.object({ kind: z.literal("links"), label: z.string(), links: z.array(issueLink) }),
]);

const issueDetail = issueSummary.extend({
  reporter: z.string().nullable(),
  created: z.string(),
  labels: z.array(z.string()),
  /** The description as Markdown, converted from the issue's Atlassian Document Format. */
  description: z.string(),
  attachments: z.array(attachment),
  /** The optional fields the config asks for, in config order. Empty when none are asked for. */
  details: z.array(detailEntry),
  /** How many comments the issue has. The comments themselves are not shown. */
  comments: z.number(),
  url: z.string(),
});

export const searchParams = z.object({
  jql: z.string().trim().min(1, "Enter a JQL query").max(4000),
  pageToken: z.string().min(1).optional(),
});

const searchResult = z.object({
  issues: z.array(issueSummary),
  /** Pass it back as `pageToken` for the next page; null on the last page. */
  nextPageToken: z.string().nullable(),
});

export const countParams = searchParams.pick({ jql: true });

/** About how many issues the JQL matches, as Jira estimates it. */
const countResult = z.object({ count: z.number() });

export const issueParams = z.object({ key: issueKey });

// A saved query with its table columns resolved: its own, or the config's default.
const savedQuery = z.object({
  name: z.string(),
  jql: z.string(),
  columns: columnList,
});

const savedQueries = z.object({
  /** The columns a custom JQL search shows. */
  columns: columnList,
  queries: z.array(savedQuery),
});

export const methods = {
  search: { params: searchParams, result: searchResult },
  count: { params: countParams, result: countResult },
  issue: { params: issueParams, result: issueDetail },
  savedQueries: { result: savedQueries },
};

export type IssueSummary = z.infer<typeof issueSummary>;
export type IssueDetail = z.infer<typeof issueDetail>;
export type SearchResult = z.infer<typeof searchResult>;
export type SavedQuery = z.infer<typeof savedQuery>;
export type SavedQueryList = z.infer<typeof savedQueries>;
export type Attachment = z.infer<typeof attachment>;
export type DetailEntry = z.infer<typeof detailEntry>;
