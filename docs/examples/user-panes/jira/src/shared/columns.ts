import { z } from "zod";

/**
 * The columns of the list view's table, after the issue key (which always comes first, since it
 * is the link to the issue). The config names them; the view shows them in config order.
 */
export const COLUMN_NAMES = [
  "summary",
  "status",
  "type",
  "priority",
  "assignee",
  "updated",
] as const;

export type ColumnName = (typeof COLUMN_NAMES)[number];

/** A list of columns, in the order written, each named once. */
export const columnList = z
  .array(z.enum(COLUMN_NAMES))
  .min(1)
  .max(COLUMN_NAMES.length)
  .refine((names) => new Set(names).size === names.length, "must not repeat a column");

/** The header the view shows for each column. */
export const COLUMN_LABEL: Record<ColumnName, string> = {
  summary: "Summary",
  status: "Status",
  type: "Type",
  priority: "Priority",
  assignee: "Assignee",
  updated: "Updated",
};

/** The columns a list shows when the config names none. */
export const DEFAULT_COLUMNS: readonly ColumnName[] = COLUMN_NAMES;
