import { initTRPC } from "@trpc/server";
import superjson from "superjson";

// @unit sdk.trpc-base Shared tRPC builder for every procedure fragment
// Panes build their own fragments against this builder and the
// composition root merges them, so the SDK carries no knowledge of the
// application surface.
/** @public What a procedure tells its callers; `pane-ade ctl procedures` prints it. */
export interface ProcedureMeta {
  /** What the procedure does and what a caller must know before calling it. */
  description: string;
}

export const t = initTRPC.meta<ProcedureMeta>().create({ transformer: superjson });
