import type { z } from "zod";

/**
 * What a user pane declares for one server method: a zod schema for its params and one for
 * its result. Either may be left out: no `params` means the method takes none, and no `result`
 * leaves the result unchecked.
 * @public Contract for user panes.
 */
export interface PaneMethodSchema {
  readonly params?: z.ZodType;
  readonly result?: z.ZodType;
}

/**
 * A pane's `methods` export from its shared entry: one `PaneMethodSchema` per server method. The
 * host checks every call against it, and the client types `callPane` from `typeof methods`.
 * @public Contract for user panes.
 */
export type PaneMethodSchemas = Readonly<Record<string, PaneMethodSchema>>;

/** The params a caller sends to a method, as its schema accepts them. */
/** @public Contract for user panes. */
export type PaneMethodParams<S extends PaneMethodSchema> = S extends {
  readonly params: infer P extends z.ZodType;
}
  ? z.input<P>
  : undefined;

/** The result a caller gets from a method, as its schema produces it. */
/** @public Contract for user panes. */
export type PaneMethodResult<S extends PaneMethodSchema> = S extends {
  readonly result: infer R extends z.ZodType;
}
  ? z.output<R>
  : unknown;
