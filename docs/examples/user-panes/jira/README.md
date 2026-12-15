# Jira user pane

A lightweight Jira Cloud viewer with two pane types:

- **list** (`jira-list`): a query menu, a count line and the issues the search returns, as a table
  whose columns resize by dragging a header edge. The menu filters the saved queries from the config
  as you type, offers the typed text as JQL, and has "Edit JQL…" for the raw query box. The count line
  shows the loaded issues, about how many match (Jira's approximate count), and when the list loaded;
  the button beside the menu refreshes it. Load more fetches the next page. Clicking a row shows the
  issue in the detail pane beside the list, the same pane each time, and the list keeps focus.
  Ctrl-click or middle-click opens the issue in a new pane. The list keeps its query and results when
  the layout changes around it.
- **detail** (`jira-detail`): one issue, with its fields, description as Markdown, attachments and a
  link to Jira. Images and videos the description embeds show where it embeds them; a video plays
  inline. Clicking an image, or a video's name, opens it in the media viewer as a tab beside the
  detail. The parent, the sub-tasks and the issue links show as three tables, and the attachments
  as a fourth (name, type, size, when, by whom); their columns resize, and a click anywhere on a row
  opens it: a related issue as a new tab, an image or video in the media viewer, any other file as a
  download. An issue opened by the "Open a Jira issue" command opens in its own pane.

Attachments load through the pane's HTTP route, `/api/user-panes/jira/http/attachment/<id>`, which
answers with Jira's redirect to its media service. That URL is signed for the one file and a short
time, so the browser streams and seeks a video straight from Jira and the API token stays on the
server.

Jira Cloud only: it calls `/rest/api/3/search/jql`, `/rest/api/3/search/approximate-count` and
`/rest/api/3/issue/{key}` with your email and
an API token.

## Install

```sh
cp -r docs/examples/user-panes/jira ~/.config/pane-ade/user-panes/
(cd ~/.config/pane-ade/user-panes/jira && bun install)
echo 'JIRA_API_TOKEN=...' > ~/.config/pane-ade/user-panes/jira/.env   # your Atlassian API token
```

Create the token at https://id.atlassian.com/manage-profile/security/api-tokens. The pane reads the
token from `.env` in its own folder; a `JIRA_API_TOKEN` set in the shell takes precedence over it.
Keep `.env` out of git. Restart pane-ade, then run "New Jira list pane" from the command palette, or
"Open a Jira issue" to type a key.

## Config

The pane keeps its config in `pane-ade.json` in its own folder, next to `package.json`. Edit it there;
an edit applies to the next search or issue, with no restart.

```json
{
  "baseUrl": "https://your-site.atlassian.net",
  "email": "you@example.com",
  "apiTokenEnv": "JIRA_API_TOKEN",
  "maxResults": 50,
  "savedQueries": [
    { "name": "My open issues", "jql": "assignee = currentUser() AND resolution = Unresolved" }
  ]
}
```

`columns` sets the list view's table columns, in order: `summary`, `status`, `type`, `priority`,
`assignee`, `updated`. The issue key always comes first. A custom JQL search and a saved query without
its own `columns` use these. A saved query can set its own:

```json
"columns": ["summary", "status", "assignee"]
```

The detail view always shows the parent, sub-tasks and issue links, with their status. `detailFields`
adds these optional fields after them, in the order written: `labels`, `components`, `fixVersions`,
`resolution`, `duedate`, `environment`, `timetracking`, `watches`, `votes`. Empty (the default) adds none.

`customFields` adds custom fields after them. Jira names a custom field only by its id, so each entry
gives the id and the label the view shows:

```json
"customFields": [{ "id": "customfield_10014", "label": "Epic link" }]
```

A text value shows as text, an option list as badges, and a rich text value as Markdown.

Personal values can go in `pane-ade.local.json` in the same folder, which merges over `pane-ade.json`
and is kept out of git. `baseUrl` and `email` are required. The token is never in the config: `apiTokenEnv` names the
variable that holds it, in the shell or in the pane's `.env` file, because the config folder is often a
git repo.

## Files

- **shared** (`src/shared/`): the two pane types, the `jira` config section (`config.ts`), and the
  zod schema of each server method (`methods.ts`).
- **server** (`src/server/`): `jira.ts` calls Jira with basic auth and flattens descriptions from
  Atlassian Document Format to text; `index.ts` serves `savedQueries`, `search` and `issue`.
  `jira.test.ts` covers the text flattening, the request URLs and the token check.
- **client** (`src/client/`): `ListPane.tsx`, `DetailPane.tsx`, and `open-issue.ts`, which opens a
  detail pane for a key. The `jira.openIssue` command takes a `key` argument, so a link pattern can
  open an issue: `{ "pattern": "\\b[A-Z]{3,4}-\\d+\\b", "panes": ["terminal"], "command": "jira.openIssue", "args": { "key": "$text" } }`.
  Without a key it asks for one.
- **styling**: `jira.css` styles the `data-pane-ade-slot` hooks `jira-list-pane`, `jira-form`,
  `jira-saved`, `jira-results`, `jira-key`, `jira-summary`, `jira-status`, `jira-assignee`,
  `jira-issue`, `jira-meta`, `jira-description`, `jira-empty`, `jira-loading` and `jira-error`.

## Limits

- Descriptions are flattened to text: tables and panels keep their text but lose their layout.
- The `network` and `env.read` capability labels are declared in `package.json`; nothing enforces them.
- Check the types with `bunx tsc -p .` in this folder after `bun install`.
