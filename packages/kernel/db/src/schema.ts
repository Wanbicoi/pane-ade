import type { Kysely, Transaction } from "kysely";
import type { DB } from "./schema.generated.ts";

/** @public */
export type SettingsRow = DB["settings"];

/** @public */
export type WorkspaceRow = DB["workspaces"];

/** @public */
export type PaneRow = DB["panes"];

/** @public */
export type SurfaceRow = DB["surfaces"];

export type PaneAdeSchema = DB;

export type PaneAdeDatabase = Kysely<PaneAdeSchema>;

/** One open transaction on the main database. */
export type PaneAdeTransaction = Transaction<PaneAdeSchema>;

/**
 * Where a statement runs: the database for a read outside a transaction, the
 * transaction handle inside one. Services take this, never `PaneAdeDatabase`, so a
 * read joins the write it belongs to.
 */
export type PaneAdeExecutor = Kysely<PaneAdeSchema> | PaneAdeTransaction;
