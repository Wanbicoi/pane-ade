import { z } from "zod";

/**
 * The most a pane's view state may weigh once serialized. A cursor or a scroll anchor is far smaller.
 * @public Exercised by the tests.
 */
export const MAX_VIEW_BYTES = 4096;

/*
 * NOTE: A pane's view state: where it is looking (a cursor, a scroll anchor, a focused row).
 * The kernel keeps it opaque; the pane that writes it defines and validates the shape.
 */
const viewState = z
  .json()
  .refine((value) => JSON.stringify(value).length <= MAX_VIEW_BYTES, "view state is too large");

/** One pane's view state as the server holds it and pushes it. */
export const paneViewStateSchema = z.object({
  paneId: z.string(),
  view: viewState,
  /** When a restore wrote this state; a pane flashes its target for a moment after it. */
  restoredAt: z.number().int().nonnegative().optional(),
});

export type PaneViewState = z.infer<typeof paneViewStateSchema>;
