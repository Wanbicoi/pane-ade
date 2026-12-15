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
