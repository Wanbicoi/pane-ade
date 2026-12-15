import { z } from "@pane-ade/sdk/server";

// The stored and wired shapes of an agent's last report and of the pane it ran in. Each type is
// inferred from its schema, so the two cannot drift.
export const cardStateSchema = z.enum(["idle", "working", "blocked", "done", "error"]);
export const agentKindSchema = z.enum(["permission", "question", "auth"]);

export type CardState = z.infer<typeof cardStateSchema>;

/** The pane an agent ran in, as the pane was when the agent last reported. */
export const placeSchema = z.object({
  type: z.string(),
  config: z.record(z.string(), z.unknown()),
});
export type Place = z.infer<typeof placeSchema>;

/** Where a pane is: its place to reopen it, and the workspace it belongs to. Either may be unknown. */
export interface PaneSite {
  readonly place: Place | null;
  readonly workspaceId: string | null;
}

/** What the board remembers of an agent's last report, so an ended card still reads right. */
export const snapshotSchema = z.object({
  paneId: z.string(),
  recordId: z.string().nullable(),
  title: z.string().nullable(),
  app: z.string().nullable(),
  kind: agentKindSchema.nullable(),
  progress: z.number().nullable(),
  state: cardStateSchema,
  place: placeSchema.nullable(),
  /** The workspace the pane was in when the agent last reported; null for a pane not in the layout. */
  workspaceId: z.string().nullable(),
  /** The pane an ended card was reopened into; its agent, once it reports there, takes the card. */
  reopenedAs: z.string().nullable(),
  /** When a reopen of this ended card began (ms since the epoch); none once it is linked or cancelled. */
  reopening: z.number().nullable(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
