import type { Migration } from "kysely";
import { Migration0003 } from "./0003_terminal.ts";
import { Migration0009 } from "./0009_terminal_own_storage.ts";

/**
 * NOTE: The session table. The terminal process's own database starts here, and the
 * shared database ran it before the log moved, so both use the same key.
 */
export const terminalSessionMigrations: Record<string, Migration> = {
  "0003_terminal": Migration0003,
};

export const terminalMigrations: Record<string, Migration> = {
  ...terminalSessionMigrations,
  "0009_terminal_own_storage": Migration0009,
};
