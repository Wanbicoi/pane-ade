import type { Generated, Kysely } from "kysely";

/*
 * NOTE: The terminal's own table type. The pane owns its schema (the migration is
 * in `migrations/`), so it declares only the table it reads and writes rather
 * than importing the whole application database type.
 */
interface TerminalSessionsTable {
  id: string;
  pane_id: string;
  pid: number | null;
  cwd: string;
  argv: Generated<string>;
  started_at: number;
  ended_at: number | null;
  exit_code: number | null;
}

export interface TerminalSchema {
  terminal_sessions: TerminalSessionsTable;
}

export type TerminalDb = Kysely<TerminalSchema>;
