/*
 * How a running program starts itself again. A pane's child process is one more run of the
 * program, `<self> child <entry> <id> <data-dir>`: from source `bun <cli.ts>`, compiled the
 * binary alone, so a child starts the same way in development and in production. The
 * program's entry point says which at start.
 */

let command: readonly string[] | undefined;

/** Set once by the program's entry point, before any child starts. */
export function setSelfCommand(self: readonly string[]): void {
  command = self;
}

export function selfCommand(): readonly string[] {
  if (command === undefined) throw new Error("the entry point did not say how to start a child");
  return command;
}

/** What `<self> child <id>` runs: each built-in child by id, imported only by the child that needs it. */
export const childProcesses = new Map<string, () => Promise<unknown>>();

/**
 * The `bun` CLI this program carries, as a command and the environment that makes it `bun`. A
 * compiled binary is the Bun runtime with the program inside, and `BUN_BE_BUN=1` runs it as `bun`;
 * from source the program already runs under `bun`, which ignores the variable. So installing a
 * pane's packages never needs a separate bun on the PATH.
 */
export function bunCli(): { command: string; env: Readonly<Record<string, string>> } {
  return { command: process.execPath, env: { BUN_BE_BUN: "1" } };
}
