import { resolve } from "node:path";
import { PaneAdeError } from "@pane-ade/sdk";
import { defineServerPane, method, type PaneHostContext } from "@pane-ade/sdk/server";
import { attachmentIdOf } from "../shared/attachment-route.ts";
import type { JiraConfig } from "../shared/config.ts";
import { countParams, issueParams, searchParams } from "../shared/methods.ts";
import {
  attachmentLocation,
  countIssues,
  fetchIssue,
  type JiraSite,
  paneEnvOf,
  searchIssues,
  siteOf,
} from "./jira.ts";
import { savedQueriesOf } from "./saved-queries.ts";

// The pane folder, which holds the `.env` file and `pane-ade.json`; this file is in `src/server`.
const PANE_DIR = resolve(import.meta.dir, "../..");

// `config` is read on every call, so an edit applies to the next search or issue.
function configOf(ctx: PaneHostContext): JiraConfig {
  const config = ctx.config<JiraConfig>();
  if (config === undefined) {
    throw new PaneAdeError("Add a jira section to the config with baseUrl and email.");
  }
  return config;
}

function siteFor(ctx: PaneHostContext): JiraSite {
  return siteOf(configOf(ctx), paneEnvOf(PANE_DIR, process.env));
}

// rules: TS-23 exception — the loader imports a pane's server entry as its default export (docs/loader.md); remove when the loader accepts named exports.
export default defineServerPane({
  methods: {
    // The saved queries of the config, each with its columns, and the default columns.
    savedQueries: (_params, ctx) => savedQueriesOf(configOf(ctx)),

    // One page of a JQL search.
    search: method(searchParams, async ({ jql, pageToken }, ctx) =>
      searchIssues(siteFor(ctx), { jql, pageToken }),
    ),

    // About how many issues a JQL matches, for the list's count line.
    count: method(countParams, async ({ jql }, ctx) => ({
      count: await countIssues(siteFor(ctx), jql),
    })),

    // One issue, with its description as Markdown and its attachments.
    issue: method(issueParams, async ({ key }, ctx) =>
      fetchIssue(siteFor(ctx), key, {
        detailFields: configOf(ctx).detailFields,
        customFields: configOf(ctx).customFields,
      }),
    ),
  },

  // An attachment's bytes: a redirect to Jira's signed media URL, which the browser follows, so an
  // image or a video loads straight from Jira with seeking and no size cap.
  async http(request, ctx) {
    const id = attachmentIdOf(request.path);
    if (id === undefined || (request.method !== "GET" && request.method !== "HEAD")) {
      return { status: 404, body: "not found" };
    }
    return {
      status: 302,
      // The signed URL expires, so neither the browser nor a proxy may keep this answer.
      headers: {
        Location: await attachmentLocation(siteFor(ctx), id),
        "Cache-Control": "no-store",
      },
    };
  },
});
