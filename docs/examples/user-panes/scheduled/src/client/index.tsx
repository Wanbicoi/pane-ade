import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { Badge, List, ListItem, paneClient, reportError, workbench } from "@pane-ade/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { manifest, type ScheduledJob, type ScheduledRun } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";

const PANE = "scheduled";
const api = paneClient<typeof methods>(PANE);
const listeners = new Set<() => void>();
const anyPayload = { safeParse: (data: unknown) => ({ success: true as const, data }) };

interface ScheduledState {
  readonly jobs: readonly ScheduledJob[];
  readonly runs: readonly ScheduledRun[];
}

function fail(cause: unknown): void {
  reportError(cause, { source: PANE });
}

// @unit scheduled.load-state Load scheduled jobs and run history
function useScheduled(): ScheduledState | undefined {
  const [state, setState] = useState<ScheduledState>();
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const request = ++latest.current;
    // @call scheduled.list-jobs Read scheduled jobs
    api
      .call("list")
      .then(async (jobs) => {
        const histories = await Promise.all(
          jobs.map((job) => {
            // @call scheduled.run-history Read this job's recent output
            return api.call("history", { jobId: job.id });
          }),
        );
        if (latest.current === request) setState({ jobs, runs: histories.flat() });
      }, fail)
      .catch(fail);
  }, []);

  useEffect(() => {
    refresh();
    listeners.add(refresh);
    return () => {
      latest.current += 1;
      listeners.delete(refresh);
    };
  }, [refresh]);

  return state;
}

function localTime(value: string | null): string {
  return value === null ? "—" : new Date(value).toLocaleString();
}

interface JobProps {
  job: ScheduledJob;
  runs: readonly ScheduledRun[];
}

function Job({ job, runs }: JobProps) {
  return (
    <details data-pane-ade-slot="scheduled-job">
      <summary>
        <span>
          <strong>{job.title}</strong>
          <br />
          <span data-pane-ade-slot="scheduled-cron">{job.cron}</span>
        </span>
        <span data-pane-ade-slot="scheduled-next">Next: {localTime(job.nextRunAt)}</span>
      </summary>
      <p data-pane-ade-slot="scheduled-last">Last run: {localTime(job.lastRunAt)}</p>
      <pre data-pane-ade-slot="scheduled-code">{job.code}</pre>
      {runs.length === 0 ? (
        <p data-pane-ade-slot="scheduled-empty-history">No run history.</p>
      ) : (
        <List>
          {runs.map((run) => (
            <ListItem key={run.id} data-outcome={run.outcome}>
              <div data-pane-ade-slot="scheduled-run">
                <div data-pane-ade-slot="scheduled-run-heading">
                  <Badge
                    variant={
                      run.outcome === "success"
                        ? "success"
                        : run.outcome === "skipped"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {run.outcome}
                  </Badge>
                  <time dateTime={run.startedAt}>{localTime(run.startedAt)}</time>
                  <span>Exit: {run.exitCode ?? "—"}</span>
                </div>
                {run.stdout ? <pre data-pane-ade-slot="scheduled-output">{run.stdout}</pre> : null}
                {run.stderr ? <pre data-pane-ade-slot="scheduled-error">{run.stderr}</pre> : null}
              </div>
            </ListItem>
          ))}
        </List>
      )}
    </details>
  );
}

// @unit scheduled.pane-scheduled View scheduled jobs and run history #pane
function ScheduledView() {
  // @call scheduled.load-state Load the view data
  const state = useScheduled();
  if (state === undefined) return <p data-pane-ade-slot="scheduled-loading">Loading jobs…</p>;
  if (state.jobs.length === 0)
    return <p data-pane-ade-slot="scheduled-empty">No scheduled jobs.</p>;
  return (
    <div data-pane-ade-slot="scheduled">
      <List>
        {state.jobs.map((job) => (
          <ListItem key={job.id}>
            <Job job={job} runs={state.runs.filter((run) => run.jobId === job.id)} />
          </ListItem>
        ))}
      </List>
    </div>
  );
}

const view: PaneView = {
  icon: "calendar-clock",
  title: () => "Scheduled jobs",
  View: ScheduledView,
};

const target = { kind: "pane", type: "scheduled" } as const;
const client: ClientManifest = {
  ...manifest,
  views: { scheduled: view },
  commandHandlers: {
    "pane.newScheduled": () => void workbench.open({ target }),
  },
  activate(ctx) {
    ctx.onPush("scheduled.changed", anyPayload, () => {
      for (const listener of listeners) listener();
    });
  },
};

export default client;
