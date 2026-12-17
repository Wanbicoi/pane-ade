import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  createLocalHost,
  defineServerPane,
  method,
  type PaneHostContext,
} from "@pane-ade/sdk/server";
import { Cron } from "croner";
import { type Kysely, sql } from "kysely";
import type { ScheduledJob, ScheduledRun } from "../shared/index.ts";
import { createParams, historyParams, removeParams } from "../shared/methods.ts";
import { nextCronRun } from "./cron.ts";
import { paneAdeCommand } from "./pane-ade-command.ts";

interface ScheduledSchema {
  scheduled_job: {
    id: string;
    title: string;
    cron: string;
    code: string;
    created_at: string;
    next_run_at: string | null;
    last_run_at: string | null;
  };
  scheduled_run: {
    id: string;
    job_id: string;
    scheduled_at: string;
    started_at: string;
    finished_at: string;
    outcome: "success" | "failure" | "skipped";
    stdout: string;
    stderr: string;
    exit_code: number | null;
  };
}

const migrations = {
  "0001_scheduled": {
    async up(db: Kysely<ScheduledSchema>) {
      await db.schema
        .createTable("scheduled_job")
        .addColumn("id", "text", (column) => column.primaryKey())
        .addColumn("cron", "text", (column) => column.notNull())
        .addColumn("code", "text", (column) => column.notNull())
        .addColumn("created_at", "text", (column) => column.notNull())
        .addColumn("next_run_at", "text")
        .addColumn("last_run_at", "text")
        .execute();
      await db.schema
        .createTable("scheduled_run")
        .addColumn("id", "text", (column) => column.primaryKey())
        .addColumn("job_id", "text", (column) => column.notNull())
        .addColumn("scheduled_at", "text", (column) => column.notNull())
        .addColumn("started_at", "text", (column) => column.notNull())
        .addColumn("finished_at", "text", (column) => column.notNull())
        .addColumn("outcome", "text", (column) => column.notNull())
        .addColumn("stdout", "text", (column) => column.notNull())
        .addColumn("stderr", "text", (column) => column.notNull())
        .addColumn("exit_code", "integer")
        .execute();
      await db.schema
        .createIndex("scheduled_run_job_id")
        .on("scheduled_run")
        .column("job_id")
        .execute();
    },
  },
  "0002_scheduled_job_title": {
    async up(db: Kysely<ScheduledSchema>) {
      await db.schema
        .alterTable("scheduled_job")
        .addColumn("title", "text", (column) => column.notNull().defaultTo(""))
        .execute();
      await db.updateTable("scheduled_job").set({ title: sql`cron` }).execute();
    },
  },
};

type ScheduledDatabase = Kysely<ScheduledSchema>;

let opened: Promise<ScheduledDatabase> | undefined;
function database(ctx: PaneHostContext): Promise<ScheduledDatabase> {
  opened ??= ctx.openDatabase<ScheduledSchema>(migrations);
  return opened;
}

function jobFromRow(row: ScheduledSchema["scheduled_job"]): ScheduledJob {
  return {
    id: row.id,
    title: row.title,
    cron: row.cron,
    code: row.code,
    createdAt: row.created_at,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
  };
}

function runFromRow(row: ScheduledSchema["scheduled_run"]): ScheduledRun {
  return {
    id: row.id,
    jobId: row.job_id,
    scheduledAt: row.scheduled_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    outcome: row.outcome,
    stdout: row.stdout,
    stderr: row.stderr,
    exitCode: row.exit_code,
  };
}

const timers = new Map<string, Cron>();
const running = new Set<string>();
const activeRuns = new Map<string, AbortController>();
const localHost = createLocalHost();
const paneRoot = resolve(import.meta.dir, "../..");
let activation: Promise<void> | undefined;

function announce(ctx: PaneHostContext): void {
  ctx.publish("scheduled.changed", {});
}

// @unit scheduled.execute-job Run a due script and record its output
async function saveRun(
  ctx: PaneHostContext,
  job: ScheduledSchema["scheduled_job"],
  scheduledAt: Date,
): Promise<void> {
  if (running.has(job.id)) {
    const db = await database(ctx);
    const now = new Date().toISOString();
    await db
      .insertInto("scheduled_run")
      .values({
        id: randomUUID(),
        job_id: job.id,
        scheduled_at: scheduledAt.toISOString(),
        started_at: now,
        finished_at: now,
        outcome: "skipped",
        stdout: "",
        stderr: "Skipped because the previous run is still in progress.",
        exit_code: null,
      })
      .execute();
    announce(ctx);
    return;
  }
  running.add(job.id);

  const db = await database(ctx);
  const runId = randomUUID();
  const startedAt = new Date();
  const scriptPath = join(paneRoot, `.scheduled-${runId}.mjs`);
  const controller = new AbortController();
  activeRuns.set(job.id, controller);
  let stdout = "";
  let stderr = "";
  let exitCode: number | null = null;
  let outcome: ScheduledRun["outcome"] = "failure";

  try {
    await writeFile(scriptPath, job.code, { encoding: "utf8", flag: "wx" });
    const cli = paneAdeCommand(process.env);
    const result = await localHost.exec.run(cli.command, [...cli.args, "bun", "run", scriptPath], {
      cwd: paneRoot,
      env: {
        PANE_ADE_TASK_ID: job.id,
        PANE_ADE_TASK_CRON: job.cron,
        PANE_ADE_SCHEDULED_AT: scheduledAt.toISOString(),
        PANE_ADE_RUN_ID: runId,
      },
      timeoutMs: 5 * 60_000,
      maxOutputBytes: 1_000_000,
      signal: controller.signal,
    });
    stdout = result.stdout;
    stderr = result.stderr;
    exitCode = result.exitCode;
    outcome = exitCode === 0 ? "success" : "failure";
  } catch (error) {
    stderr = error instanceof Error ? error.message : String(error);
  } finally {
    await rm(scriptPath, { force: true });
    running.delete(job.id);
    activeRuns.delete(job.id);
  }

  const finishedAt = new Date().toISOString();
  const nextRunAt = timers.get(job.id)?.nextRun()?.toISOString() ?? null;
  const stillScheduled = await db
    .selectFrom("scheduled_job")
    .select("id")
    .where("id", "=", job.id)
    .executeTakeFirst();
  if (stillScheduled === undefined) return;
  await db
    .insertInto("scheduled_run")
    .values({
      id: runId,
      job_id: job.id,
      scheduled_at: scheduledAt.toISOString(),
      started_at: startedAt.toISOString(),
      finished_at: finishedAt,
      outcome,
      stdout,
      stderr,
      exit_code: exitCode,
    })
    .execute();
  await db
    .updateTable("scheduled_job")
    .set({ last_run_at: finishedAt, next_run_at: nextRunAt })
    .where("id", "=", job.id)
    .execute();
  announce(ctx);
}

// @unit scheduled.schedule-job Schedule a job's next occurrence
async function schedule(
  ctx: PaneHostContext,
  job: ScheduledSchema["scheduled_job"],
): Promise<void> {
  timers.get(job.id)?.stop();
  const cron = new Cron(
    job.cron,
    (current) => {
      const scheduledAt = current.currentRun() ?? new Date();
      // @call scheduled.execute-job Execute this occurrence
      void saveRun(ctx, job, scheduledAt).catch((error: unknown) => {
        ctx.log("error", `scheduled run failed: ${String(error)}`, { jobId: job.id });
      });
    },
    { mode: "5-part" },
  );
  timers.set(job.id, cron);
  const nextRunAt = cron.nextRun()?.toISOString() ?? null;
  await (await database(ctx))
    .updateTable("scheduled_job")
    .set({ next_run_at: nextRunAt })
    .where("id", "=", job.id)
    .execute();
}

async function restore(ctx: PaneHostContext): Promise<void> {
  const jobs = await (await database(ctx)).selectFrom("scheduled_job").selectAll().execute();
  for (const job of jobs) await schedule(ctx, job);
}

function start(ctx: PaneHostContext): Promise<void> {
  activation ??= restore(ctx);
  return activation;
}

export default defineServerPane({
  activate(ctx) {
    void start(ctx).catch((error: unknown) => {
      ctx.log("error", `could not restore scheduled jobs: ${String(error)}`);
    });
  },
  dispose() {
    for (const timer of timers.values()) timer.stop();
    timers.clear();
    for (const controller of activeRuns.values()) controller.abort();
    activeRuns.clear();
  },
  methods: {
    // @unit scheduled.create-job Create a titled cron job from a cron expression and script
    create: method(createParams, async ({ title, cron: expression, code }, ctx) => {
      await start(ctx);
      const nextRunAt = nextCronRun(expression);
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      const db = await database(ctx);
      await db
        .insertInto("scheduled_job")
        .values({
          id,
          title,
          cron: expression,
          code,
          created_at: createdAt,
          next_run_at: nextRunAt?.toISOString() ?? null,
          last_run_at: null,
        })
        .execute();
      const row = await db
        .selectFrom("scheduled_job")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirstOrThrow();
      await schedule(ctx, row);
      announce(ctx);
      return jobFromRow(row);
    }),

    // @unit scheduled.remove-job Remove a scheduled job and its history
    remove: method(removeParams, async ({ id }, ctx) => {
      await start(ctx);
      timers.get(id)?.stop();
      timers.delete(id);
      activeRuns.get(id)?.abort();
      const db = await database(ctx);
      await db.deleteFrom("scheduled_run").where("job_id", "=", id).execute();
      const result = await db.deleteFrom("scheduled_job").where("id", "=", id).executeTakeFirst();
      announce(ctx);
      return Number(result.numDeletedRows) > 0;
    }),

    // @unit scheduled.list-jobs List scheduled jobs and their next run
    list: async (_params, ctx) => {
      await start(ctx);
      const rows = await (await database(ctx))
        .selectFrom("scheduled_job")
        .selectAll()
        .orderBy("created_at", "desc")
        .execute();
      return rows.map(jobFromRow);
    },

    // @unit scheduled.run-history Read recorded output from recent runs
    history: method(historyParams, async ({ jobId }, ctx) => {
      await start(ctx);
      let query = (await database(ctx)).selectFrom("scheduled_run").selectAll();
      if (jobId !== undefined) query = query.where("job_id", "=", jobId);
      const rows = await query.orderBy("scheduled_at", "desc").limit(100).execute();
      return rows.map(runFromRow);
    }),
  },
});
