import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";

/** Directories whose listing changed, relative to `root`, the folder a pane's tree starts at. */
const explorerChangedEventSchema = z.object({
  workspaceId: z.string(),
  root: z.string(),
  paths: z.array(z.string()),
});

export type ExplorerChangedEvent = z.infer<typeof explorerChangedEventSchema>;

/** The explorer watcher as it crosses a process boundary. Bump `minor` for additions, `major` for breaks. */
export const EXPLORER_CONTRACT = defineContract({
  id: "explorer.watch",
  version: { major: 2, minor: 1 },
  methods: {
    setPane: {
      params: z.tuple([
        z.string(),
        z.string(),
        z.string(),
        z.string(),
        z.array(z.string()).readonly(),
      ]),
      result: z.null(),
    },
    forgetPane: { params: z.tuple([z.string()]), result: z.null() },
  },
  events: { changed: { subscribe: "onChange", payload: explorerChangedEventSchema } },
});
