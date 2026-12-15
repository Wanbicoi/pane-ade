import { initTRPC } from "@trpc/server";
import superjson from "superjson";

// @unit sdk.trpc-base Shared tRPC builder for every procedure fragment
// Panes build their own fragments against this builder and the
// composition root merges them, so the SDK carries no knowledge of the
// application surface.
export const t = initTRPC.create({ transformer: superjson });
