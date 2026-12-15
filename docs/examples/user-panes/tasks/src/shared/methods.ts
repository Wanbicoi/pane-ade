import { z } from "@pane-ade/sdk/server";

/*
 * One schema per server method. The host checks every call against this map before it reaches
 * the pane's process, the server reuses the same schemas to type its handlers, and the client
 * imports `typeof methods` (type only) to type `paneClient`.
 */
const workspaceScoped = z.object({ workspaceId: z.string() });

const taskEntry = z.object({ name: z.string(), detail: z.string().optional() });
const sourceResult = z.object({
  source: z.string(),
  tasks: z.array(taskEntry),
  error: z.string().optional(),
});
const taskCommand = z.object({
  argv: z.array(z.string()),
  cwd: z.string(),
  placement: z.enum(["tab", "split"]),
});
const taskSession = z.object({
  paneId: z.string(),
  running: z.boolean(),
  exitCode: z.number().int().nullable(),
  startedAt: z.number().int().nullable(),
});

export const commandParams = workspaceScoped.extend({
  source: z.string().min(1).max(64),
  task: z.string().min(1).max(200),
});

export const restartParams = z.object({ paneId: z.string() });

export const methods = {
  // What each source of the workspace can run.
  list: { params: workspaceScoped, result: z.array(sourceResult) },
  // The command that runs one task, resolved on the workspace's host.
  command: { params: commandParams, result: taskCommand },
  // The terminal session of every pane, read from the terminal service.
  sessions: { result: z.array(taskSession) },
  // Restart a finished run's terminal in place, through the kernel.
  restart: { params: restartParams, result: z.boolean() },
};
