import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enterQueue, liveTickets } from "./queue.ts";

const dirs: string[] = [];
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "queue-test-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function foreignTicket(dir: string, seq: number, pid: number): void {
  const ticket = { pid, cwd: "/other/worktree", label: "default", startedAt: 0 };
  writeFileSync(join(dir, `${seq}.json`), JSON.stringify(ticket));
}

/** A clock that only moves when the queue sleeps. */
function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void> } {
  let time = Date.now();
  return {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  };
}

describe("verify queue", () => {
  test("an empty queue lets the run in at once, and release frees the ticket", async () => {
    const dir = scratch();
    const entry = await enterQueue({ dir, label: "default", maxWaitMs: 1000 });
    expect(entry.ok).toBe(true);
    expect(readdirSync(dir)).toHaveLength(1);
    if (entry.ok) entry.turn.release();
    expect(readdirSync(dir)).toHaveLength(0);
  });

  test("a run waits for a live ticket ahead of it, then goes", async () => {
    const dir = scratch();
    foreignTicket(dir, 1, 4242);
    let alive = true;
    const waits: string[] = [];
    const clock = fakeClock();
    const entry = await enterQueue({
      dir,
      label: "default",
      maxWaitMs: 10_000,
      isAlive: (pid) => pid !== 4242 || alive,
      onWait: (ahead) => {
        waits.push(ahead.cwd);
        alive = false;
      },
      ...clock,
    });
    expect(waits).toEqual(["/other/worktree"]);
    expect(entry.ok).toBe(true);
    if (entry.ok) entry.turn.release();
  });

  test("tickets are numbered after the highest one taken", async () => {
    const dir = scratch();
    foreignTicket(dir, 7, 4242);
    const entry = await enterQueue({
      dir,
      label: "default",
      maxWaitMs: 0,
      isAlive: () => true,
      ...fakeClock(),
    });
    expect(entry.ok).toBe(false);
    expect(readdirSync(dir)).toEqual(["7.json"]);
  });

  test("a ticket of a dead pid is swept", () => {
    const dir = scratch();
    foreignTicket(dir, 1, 4242);
    expect(liveTickets(dir, () => false, Date.now())).toHaveLength(0);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  test("gives up past the wait ceiling, names who is ahead and leaves no ticket behind", async () => {
    const dir = scratch();
    foreignTicket(dir, 1, 4242);
    const entry = await enterQueue({
      dir,
      label: "default",
      maxWaitMs: 5000,
      pollMs: 1000,
      isAlive: () => true,
      ...fakeClock(),
    });
    expect(entry.ok).toBe(false);
    if (!entry.ok) expect(entry.ahead.cwd).toBe("/other/worktree");
    expect(readdirSync(dir)).toEqual(["1.json"]);
  });
});
