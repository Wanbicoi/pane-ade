# Scheduled jobs example pane

A read-only viewer for cron jobs and their latest 100 recorded runs. Agents create and remove jobs
through the pane's server methods with `pane-ade ctl`; this pane does not create or edit jobs in its
UI.

## Install

```sh
cp -r docs/examples/user-panes/scheduled ~/.config/pane-ade/user-panes/
(cd ~/.config/pane-ade/user-panes/scheduled && pane-ade bun install)
```

Restart pane-ade, then run **Scheduled jobs** from the command palette. This example depends on
`croner` for five-field cron parsing, next-run calculation and timer scheduling. Expressions use
the server's local timezone.

## Create a job through ctl

Create jobs with `title`, `cron` and `code`. Titles are required, trimmed and limited to 120
characters. The pane generates the job id:

```sh
pane-ade ctl call userPane.invoke \
  '{"paneId":"<scheduled-pane-id>","method":"create","params":{"title":"Weekday workspace report","cron":"0 9 * * 1-5","code":"import { ctl } from \"./ctl.mjs\";\nconsole.log(JSON.stringify(ctl(\"pane.list\")));"}}'
```

The code is the complete `.mjs` source, not a function body. At each scheduled time the pane writes
it temporarily beside `ctl.mjs`, then runs `pane-ade bun run <temporary-script>`. The script can
import `./ctl.mjs` to call procedures, like `scripts/dev/open-review.mjs`. It needs no shebang or
`process.argv` arguments. When `PANE_ADE_SELF` is set, the runner uses that command plus the `bun`
subcommand; otherwise it expects `pane-ade` on `PATH`.

The scheduler adds these environment variables to the process:

| Variable                | Value                              |
| ----------------------- | ---------------------------------- |
| `PANE_ADE_TASK_ID`      | Generated job id                   |
| `PANE_ADE_TASK_CRON`    | Job's cron expression              |
| `PANE_ADE_SCHEDULED_AT` | Scheduled time as an ISO timestamp |
| `PANE_ADE_RUN_ID`       | Unique run id                      |

Other environment variables are inherited from pane-ade's server process. The scheduler does not
invent `PANE_ADE_PANE_ID`: a scheduled run has no calling agent-pane id. A script that needs a pane
id must read one using ctl or include it in its own source.

## Manage and inspect jobs

Use the returned `id` for later calls:

```sh
pane-ade ctl call userPane.invoke \
  '{"paneId":"<scheduled-pane-id>","method":"list","params":{}}'
pane-ade ctl call userPane.invoke \
  '{"paneId":"<scheduled-pane-id>","method":"history","params":{"jobId":"<job-id>"}}'
pane-ade ctl call userPane.invoke \
  '{"paneId":"<scheduled-pane-id>","method":"remove","params":{"id":"<job-id>"}}'
```

Each run records stdout, stderr, exit status and timestamps. Runs have a five-minute timeout and
one-megabyte combined output limit. Scripts run as the pane-ade user with that user's permissions;
only schedule trusted code.
