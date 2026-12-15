import { z } from "zod";

/**
 * What a pane says the user has selected in it, in words another program can act on.
 * A pane's view reads it on demand (`useSelectionSource`); a selection action receives it.
 */
export const paneSelectionSchema = z.object({
  /** The selected text, as the user sees it. */
  text: z.string().min(1),
  /**
   * Where it came from, as one line a reader (a person or a program) can follow, such as
   * `src/a.ts:10-14` or `terminal "build"`. A receiver that understands nothing else prints it.
   */
  cite: z.string().min(1),
  /** The file span the selection covers, when it is in a file, so a receiver can open or link it. */
  file: z
    .object({
      path: z.string().min(1),
      startLine: z.number().int().positive(),
      endLine: z.number().int().positive(),
      /** The folder a relative `path` is read in, when it is not the workspace's own. */
      root: z.string().optional(),
    })
    .optional(),
  /** Pane-specific detail a receiver may understand; the kernel never reads it. */
  data: z.record(z.string(), z.unknown()).optional(),
});

export type PaneSelection = z.infer<typeof paneSelectionSchema>;

/**
 * The arguments a selection action's handler receives (`CommandMeta.selection`): the
 * selection and the pane it is in, plus, when the action asks for a note, what the user
 * wrote and which of its note actions they chose (the text may be empty).
 */
export const selectionActionArgsSchema = z.object({
  selection: paneSelectionSchema,
  sourcePaneId: z.string(),
  note: z.object({ text: z.string(), action: z.string() }).optional(),
});

export type SelectionActionArgs = z.infer<typeof selectionActionArgsSchema>;
