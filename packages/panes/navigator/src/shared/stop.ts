import { z } from "zod";

export const MAX_STOPS = 500;

export const MAX_STOPS_LIMIT = 2000;

/** The most removals one save may carry: a trim can drop a whole tree and its dead branches. */
export const MAX_REMOVES_LIMIT = MAX_STOPS_LIMIT * 2;

/*
 * NOTE: Where the user was: the pane (by type, id and workspace), what it was pointed at (its
 * config), where it was looking (its view state) and a label to show on the node. The
 * navigator knows no pane type: it keeps config and view as they are and writes them back.
 */
export const placeSchema = z.object({
  paneType: z.string(),
  paneId: z.string(),
  workspaceId: z.string(),
  config: z.json(),
  view: z.json().nullable(),
  label: z.string(),
});

export const stopSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  place: placeSchema,
  at: z.number(),
  visitedChild: z.string().nullable(),
  /** The line the stop was created at: small cursor moves in the same file fold into it while they stay near this line. */
  anchor: z.number().nullable(),
});

export const navigatorLoadSchema = z.object({
  stops: z.array(stopSchema),
  current: z.string().nullable(),
});

export const navigatorSaveParams = z.object({
  upsert: z
    .array(stopSchema)
    .max(MAX_STOPS_LIMIT)
    .meta({ description: "Stops to add or replace, matched by id." }),
  remove: z
    .array(z.string())
    .max(MAX_REMOVES_LIMIT)
    .meta({ description: "Ids of stops to delete." }),
  current: z.string().nullable().meta({ description: "The id of the stop the user is at." }),
});

export type Place = z.infer<typeof placeSchema>;
export type Stop = z.infer<typeof stopSchema>;
export type NavigatorLoad = z.infer<typeof navigatorLoadSchema>;
export type NavigatorSaveParams = z.infer<typeof navigatorSaveParams>;
