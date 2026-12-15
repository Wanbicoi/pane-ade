import { z } from "zod";
import { MAX_STOPS, MAX_STOPS_LIMIT } from "./stop.ts";

// @unit navigator.config The navigator pane's settings
export const navigatorConfigSchema = z
  .strictObject({
    maxStops: z.number().int().min(10).max(MAX_STOPS_LIMIT).default(MAX_STOPS).meta({
      description:
        "How many stops the history tree keeps. The oldest dead branch goes first; a history that is one straight line loses its root. Lowering it trims the stored tree when it is read, or when the next place is recorded.",
    }),
  })
  .prefault({})
  .meta({ description: "The navigator pane's history tree." });
