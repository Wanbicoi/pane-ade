import { z } from "@pane-ade/sdk/server";

const job = z.object({
  id: z.string(),
  title: z.string(),
  cron: z.string(),
  code: z.string(),
  createdAt: z.string(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
});

const run = z.object({
  id: z.string(),
  jobId: z.string(),
  scheduledAt: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  outcome: z.enum(["success", "failure", "skipped"]),
  stdout: z.string(),
  stderr: z.string(),
  exitCode: z.number().nullable(),
});

export const createParams = z.object({
  title: z.string().trim().min(1).max(120),
  cron: z.string().trim().min(1),
  code: z.string().min(1),
});
export const removeParams = z.object({ id: z.string().min(1) });
export const historyParams = z.object({ jobId: z.string().optional() });

export const methods = {
  create: { params: createParams, result: job },
  remove: { params: removeParams, result: z.boolean() },
  list: { result: z.array(job) },
  history: { params: historyParams, result: z.array(run) },
};
