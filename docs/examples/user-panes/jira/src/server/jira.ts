import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { PaneAdeError } from "@pane-ade/sdk";
import { z } from "zod";
import type { JiraConfig } from "../shared/config.ts";
import { ALWAYS_SHOWN, type DetailFieldName, JIRA_FIELD_ID } from "../shared/detail-fields.ts";
import type { IssueDetail, IssueSummary, SearchResult } from "../shared/methods.ts";
import { adfToMarkdown } from "./adf.ts";
import { formatCustom, formatDetails } from "./detail.ts";

/** A Jira Cloud site and the credentials to read it. */
export interface JiraSite {
  readonly baseUrl: string;
  readonly email: string;
  readonly token: string;
  readonly maxResults: number;
}

/**
 * The pane's folder, which the loader names in PANE_ADE_PANE_DIR. It is not derived from
 * `import.meta.dir`: a compiled program (the Windows build) gives that a virtual path.
 */
export function paneDirOf(env: Record<string, string | undefined>): string {
  const dir = env.PANE_ADE_PANE_DIR;
  if (dir === undefined || dir === "") {
    throw new PaneAdeError(
      "The Jira pane did not get its folder from pane-ade (PANE_ADE_PANE_DIR is unset). Restart pane-ade.",
    );
  }
  return dir;
}

/**
 * The environment the pane reads: the `.env` file at `file`, with the shell's variables over it.
 * The file is read on each call, so an edit applies to the next search or issue.
 */
export function paneEnvOf(
  file: string,
  shell: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (!existsSync(file)) return { ...shell };
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    throw new PaneAdeError(`Cannot read the Jira pane's .env file at ${file}: ${errorText(error)}`);
  }
  return { ...parseEnv(text), ...shell };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Read the site from the config and the token from the environment variable the config names. */
export function siteOf(
  config: JiraConfig,
  env: Record<string, string | undefined>,
  envFile?: string,
): JiraSite {
  if (config.baseUrl === undefined || config.email === undefined) {
    throw new PaneAdeError("Set baseUrl and email in the jira section of the config.");
  }
  const token = env[config.apiTokenEnv];
  if (token === undefined || token === "") {
    const checked = envFile === undefined ? "" : ` (checked ${envFile})`;
    throw new PaneAdeError(
      `Set ${config.apiTokenEnv} to a Jira API token in the shell or in the pane's .env file${checked}.`,
    );
  }
  return {
    baseUrl: config.baseUrl.replace(/\/+$/, ""),
    email: config.email,
    token,
    maxResults: config.maxResults,
  };
}

export function issueUrl(site: JiraSite, key: string): string {
  return `${site.baseUrl}/browse/${key}`;
}

/** The search endpoint: `GET /rest/api/3/search/jql`, which replaced the removed `/search`. */
export function searchUrl(site: JiraSite, jql: string, pageToken?: string): URL {
  const url = new URL("/rest/api/3/search/jql", site.baseUrl);
  url.searchParams.set("jql", jql);
  url.searchParams.set("maxResults", String(site.maxResults));
  url.searchParams.set("fields", SUMMARY_FIELDS.join(","));
  if (pageToken !== undefined) url.searchParams.set("nextPageToken", pageToken);
  return url;
}

/** The issue URL, asking for the standard fields plus the Jira fields of the optional ones. */
export function issueApiUrl(site: JiraSite, key: string, optional: readonly string[] = []): URL {
  const url = new URL(`/rest/api/3/issue/${encodeURIComponent(key)}`, site.baseUrl);
  url.searchParams.set("fields", [...SUMMARY_FIELDS, ...DETAIL_FIELDS, ...optional].join(","));
  return url;
}

const SUMMARY_FIELDS = ["summary", "status", "issuetype", "priority", "assignee", "updated"];
const DETAIL_FIELDS = ["reporter", "created", "labels", "description", "attachment"];

// The parts of a Jira response the pane reads. Anything else is dropped by the parse.
const namedField = z.object({ name: z.string() });
const jiraFields = z.object({
  summary: z.string(),
  status: namedField,
  issuetype: namedField,
  priority: namedField.nullish(),
  assignee: z.object({ displayName: z.string() }).nullish(),
  updated: z.string(),
  reporter: z.object({ displayName: z.string() }).nullish(),
  created: z.string().optional(),
  labels: z.array(z.string()).optional(),
  description: z.unknown().optional(),
  attachment: z
    .array(
      z.object({
        id: z.string(),
        filename: z.string(),
        mimeType: z.string(),
        size: z.number(),
        created: z.string().optional(),
        author: z.object({ displayName: z.string() }).nullish(),
      }),
    )
    .optional(),
});
const jiraIssue = z.object({ key: z.string(), fields: jiraFields });
// The whole response body, with each field kept as it came so the optional ones can be read.
const jiraIssueBody = z.object({ key: z.string(), fields: z.record(z.string(), z.unknown()) });
const jiraComments = z.object({ total: z.number() });
const jiraSearch = z.object({
  issues: z.array(jiraIssue),
  nextPageToken: z.string().nullish(),
  isLast: z.boolean().optional(),
});

function summaryOf(issue: z.infer<typeof jiraIssue>): IssueSummary {
  const { fields } = issue;
  return {
    key: issue.key,
    summary: fields.summary,
    status: fields.status.name,
    issueType: fields.issuetype.name,
    priority: fields.priority?.name ?? null,
    assignee: fields.assignee?.displayName ?? null,
    updated: fields.updated,
  };
}

/** One page of a JQL search. `nextPageToken` is null on the last page. */
export async function searchIssues(
  site: JiraSite,
  input: { jql: string; pageToken?: string },
): Promise<SearchResult> {
  const body = jiraSearch.parse(
    await jiraRequest(site, searchUrl(site, input.jql, input.pageToken)),
  );
  const token = body.isLast === true ? null : (body.nextPageToken ?? null);
  return {
    issues: body.issues.map(summaryOf),
    nextPageToken: token,
  };
}

/** One issue, with its description as Markdown, its attachments and its comment count. */
export async function fetchIssue(
  site: JiraSite,
  key: string,
  options: {
    detailFields: readonly DetailFieldName[];
    customFields: readonly { readonly id: string; readonly label: string }[];
  },
): Promise<IssueDetail> {
  const shown = [...ALWAYS_SHOWN, ...options.detailFields];
  const optional = [
    ...shown.map((name) => JIRA_FIELD_ID[name]),
    ...options.customFields.map((field) => field.id),
  ];
  const [body, comments] = await Promise.all([
    jiraRequest(site, issueApiUrl(site, key, optional)).then((value) => jiraIssueBody.parse(value)),
    commentCount(site, key),
  ]);
  const issue = jiraIssue.parse(body);
  const attachments = issue.fields.attachment ?? [];
  return {
    ...summaryOf(issue),
    reporter: issue.fields.reporter?.displayName ?? null,
    created: issue.fields.created ?? issue.fields.updated,
    labels: issue.fields.labels ?? [],
    description: adfToMarkdown(
      issue.fields.description,
      attachments.filter((file) => isInlineMedia(file.mimeType)),
    ),
    attachments: attachments.map(({ id, filename, mimeType, size, created, author }) => ({
      id,
      filename,
      mimeType,
      size,
      created: created ?? null,
      author: author?.displayName ?? null,
    })),
    comments,
    details: [
      ...formatDetails(body.fields, shown),
      ...options.customFields.flatMap((field) => {
        const entry = formatCustom(field.label, body.fields[field.id]);
        return entry ? [entry] : [];
      }),
    ],
    url: issueUrl(site, issue.key),
  };
}

/** How many comments the issue has. The page is asked for empty: only its total is read. */
async function commentCount(site: JiraSite, key: string): Promise<number> {
  const url = new URL(`/rest/api/3/issue/${encodeURIComponent(key)}/comment`, site.baseUrl);
  url.searchParams.set("maxResults", "0");
  return jiraComments.parse(await jiraRequest(site, url)).total;
}

function authorization(site: JiraSite): string {
  return `Basic ${Buffer.from(`${site.email}:${site.token}`).toString("base64")}`;
}

/** About how many issues a JQL matches. A search page carries no total, so Jira counts apart. */
export async function countIssues(site: JiraSite, jql: string): Promise<number> {
  const url = new URL("/rest/api/3/search/approximate-count", site.baseUrl);
  return jiraCount.parse(await jiraRequest(site, url, { jql })).count;
}

const jiraCount = z.object({ count: z.number().int().nonnegative() });

// A body makes the request a JSON POST; without one it is a GET.
async function jiraRequest(site: JiraSite, url: URL, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: authorization(site),
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new PaneAdeError(
      `Jira answered ${response.status} for ${url.pathname}: ${await reasonOf(response)}`,
    );
  }
  return response.json();
}

// Jira's error bodies name the problem in `errorMessages`; a body that is not JSON gives only the status text.
async function reasonOf(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = z
      .object({ errorMessages: z.array(z.string()).optional() })
      .safeParse(JSON.parse(text));
    const messages = parsed.success ? parsed.data.errorMessages : undefined;
    if (messages !== undefined && messages.length > 0) return messages.join("; ");
  } catch {
    // Not JSON: fall through to the status text.
  }
  return response.statusText !== "" ? response.statusText : "no detail";
}

/** An image or a video, which the detail shows in the description and the media viewer plays. */
export function isInlineMedia(mimeType: string): boolean {
  return mimeType.startsWith("image/") || mimeType.startsWith("video/");
}

/**
 * Where an attachment's bytes are. Jira answers its content URL with a redirect to its media
 * service, signed for this file and for a short time, which serves byte ranges with no other
 * auth. The browser follows it, so a video streams and seeks and the API token stays here.
 */
export async function attachmentLocation(site: JiraSite, id: string): Promise<string> {
  const response = await fetch(new URL(`/rest/api/3/attachment/content/${id}`, site.baseUrl), {
    headers: { Authorization: authorization(site) },
    redirect: "manual",
  });
  const location = response.headers.get("location");
  if (response.status >= 300 && response.status < 400 && location !== null) return location;
  throw new PaneAdeError(
    `Jira answered ${response.status} for attachment ${id}: ${await reasonOf(response)}`,
  );
}
