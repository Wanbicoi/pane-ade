/**
 * A machine-wide first-in-first-out queue for heavy gate runs. Every worktree
 * and chat session shares one directory of ticket files, so concurrent runs
 * take turns instead of starving each other's PTY and child-process tests.
 * A ticket file is named by its sequence number and created exclusively, so a
 * number is held by one run; the run with the lowest live number goes first.
 * A ticket belongs to a live pid; a dead pid's ticket is swept.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/** The exit code of a run that gave up waiting; distinct from a failing gate (1). */
export const QUEUE_BUSY_EXIT = 75;

const TicketSchema = z.object({
  pid: z.number(),
  cwd: z.string(),
  label: z.string(),
  startedAt: z.number(),
});
type Ticket = z.infer<typeof TicketSchema>;

interface QueueOptions {
  readonly dir?: string;
  readonly label: string;
  /** Give up after this long. */
  readonly maxWaitMs: number;
  readonly pollMs?: number;
  readonly onWait?: (ahead: Ticket, waitedMs: number) => void;
  readonly isAlive?: (pid: number) => boolean;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

interface Turn {
  /** The ticket is released when the turn ends. */
  release(): void;
}

type Entry =
  | { readonly ok: true; readonly turn: Turn }
  | { readonly ok: false; readonly ahead: Ticket };

function defaultQueueDir(name: string): string {
  return join(tmpdir(), `pane-ade-${name}-queue`);
}

function pidIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

const TICKET_FILE = /^(\d+)\.json$/;
/** A ticket file that never parses is a crashed writer's; sweep it after this long. */
const UNREADABLE_GRACE_MS = 10_000;

interface Queued {
  readonly seq: number;
  readonly ticket: Ticket;
}

function readTicket(path: string): Ticket | undefined {
  try {
    const parsed = TicketSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Live tickets in turn order; tickets of dead pids are removed on the way. */
/** @public Used by the queue test. */
export function liveTickets(dir: string, isAlive: (pid: number) => boolean, now: number): Queued[] {
  const queued: Queued[] = [];
  for (const file of readdirSync(dir)) {
    const seq = Number(TICKET_FILE.exec(file)?.[1]);
    if (!Number.isFinite(seq)) continue;
    const path = join(dir, file);
    const ticket = readTicket(path);
    if (ticket === undefined) {
      // Half-written right now (the writer creates, then fills) or abandoned.
      const stat = statSync(path, { throwIfNoEntry: false });
      if (stat === undefined) continue;
      if (now - stat.mtimeMs > UNREADABLE_GRACE_MS) rmSync(path, { force: true });
      else queued.push({ seq, ticket: { pid: 0, cwd: "(starting)", label: "", startedAt: now } });
    } else if (isAlive(ticket.pid)) queued.push({ seq, ticket });
    else rmSync(path, { force: true });
  }
  return queued.sort((a, b) => a.seq - b.seq);
}

function takeTicket(dir: string, label: string, now: number): number {
  const taken = readdirSync(dir).map((file) => Number(TICKET_FILE.exec(file)?.[1]));
  const ticket: Ticket = { pid: process.pid, cwd: process.cwd(), label, startedAt: now };
  for (let seq = Math.max(0, ...taken.filter(Number.isFinite)) + 1; ; seq++) {
    try {
      // `wx` fails when another run took this number first; take the next one.
      writeFileSync(join(dir, `${seq}.json`), JSON.stringify(ticket), { flag: "wx" });
      return seq;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
  }
}

/** Release the ticket on exit and on SIGINT/SIGTERM; returns the manual release. */
function releaseOnExit(file: string): () => void {
  const release = (): void => rmSync(file, { force: true });
  const onInt = (): never => {
    release();
    process.exit(130);
  };
  const onTerm = (): never => {
    release();
    process.exit(143);
  };
  process.once("SIGINT", onInt);
  process.once("SIGTERM", onTerm);
  process.once("exit", release);
  return () => {
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
    process.off("exit", release);
    release();
  };
}

/** Wait until this run holds the lowest live ticket, or report who is still ahead after the ceiling. */
export async function enterQueue(options: QueueOptions): Promise<Entry> {
  const dir = options.dir ?? defaultQueueDir("verify");
  const isAlive = options.isAlive ?? pidIsAlive;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? Bun.sleep;
  const pollMs = options.pollMs ?? 1000;
  mkdirSync(dir, { recursive: true });
  const seq = takeTicket(dir, options.label, now());
  const release = releaseOnExit(join(dir, `${seq}.json`));

  const started = now();
  for (;;) {
    const ahead = liveTickets(dir, isAlive, now()).find((queued) => queued.seq < seq);
    if (ahead === undefined) return { ok: true, turn: { release } };
    const waited = now() - started;
    if (waited >= options.maxWaitMs) {
      release();
      return { ok: false, ahead: ahead.ticket };
    }
    options.onWait?.(ahead.ticket, waited);
    // Polling in order is the point: each check depends on the last one's result.
    await sleep(pollMs);
  }
}
