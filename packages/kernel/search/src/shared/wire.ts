import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";
import { fileHitSchema, searchTextResponseSchema } from "./rest.ts";
import { searchRulesSchema } from "./rules.ts";

/** File and text search as it crosses a process boundary. Bump `minor` for additions, `major` for breaks. */
export const SEARCH_CONTRACT = defineContract({
  id: "search",
  version: { major: 4, minor: 0 },
  methods: {
    search: {
      params: z.tuple([
        z.string(),
        z.string(),
        z.string(),
        z.number(),
        z.array(z.string()).readonly().optional(),
        searchRulesSchema.optional(),
      ]),
      result: z.array(fileHitSchema),
    },
    // NOTE: The first parameter of each is the host's name. `rules` and `paths` are required: the endpoint appends the cancel signal
    // after the arguments, so an optional slot would swallow it. `paths` are absolute files to search; empty searches the workspace.
    searchText: {
      params: z.tuple([
        z.string(),
        z.string(),
        z.string(),
        z.number(),
        searchRulesSchema,
        z.array(z.string()),
      ]),
      result: searchTextResponseSchema,
      cancellable: true,
    },
    invalidate: { params: z.tuple([z.string(), z.string()]), result: z.null() },
  },
});
