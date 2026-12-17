import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/** One scheduled script, as the server stores and sends it. */
export interface ScheduledJob {
  readonly id: string;
  readonly title: string;
  readonly cron: string;
  readonly code: string;
  readonly createdAt: string;
  readonly nextRunAt: string | null;
  readonly lastRunAt: string | null;
}

/** One recorded execution of a scheduled script. */
export interface ScheduledRun {
  readonly id: string;
  readonly jobId: string;
  readonly scheduledAt: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly outcome: "success" | "failure" | "skipped";
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
}

export const manifest = {
  id: "scheduled",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    scheduled: emptyPaneDefinition("scheduled", { singleton: true }),
  },
  commands: [
    {
      id: "pane.newScheduled",
      title: "Scheduled jobs",
      group: "pane",
      keywords: ["cron", "schedule", "history", "output"],
    },
  ],
} as const satisfies PaneManifest;
