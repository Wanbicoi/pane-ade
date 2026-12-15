import { z } from "zod";
import { DEFAULT_SEARCH_IGNORE } from "./rules.ts";

export const searchConfigSchema = z
  .strictObject({
    openPlacement: z.enum(["replace", "tab", "split", "float"]).default("tab").meta({
      description:
        "Where a search result opens once an editor from search is shown: a `tab` of its stack, a `split` beside it, `replace` it, or `float` over the layout. The first result always opens as a root split.",
    }),
    ignore: z
      .array(z.string().min(1).max(512))
      .max(500)
      .default([...DEFAULT_SEARCH_IGNORE])
      .meta({
        description:
          "Patterns for paths search always skips, in .gitignore syntax: a pattern without a slash matches at any depth, a trailing `/` skips a whole folder, and a leading `!` brings a path back. Later patterns win, and these win over `hidden`. The default skips build output, dependency folders and binary file types. .gitignore files are never read. This list is separate from the explorer's `ignore`.",
      }),
    limit: z.number().int().min(1).max(200).default(50).meta({
      description:
        "How many results the search pane asks each source (files, text) for, at most 200. Text search also keeps at most 5 matches per file.",
    }),
    hidden: z.array(z.string().min(1).max(512)).max(500).default([]).meta({
      description:
        "Patterns for paths search skips until the search pane's hidden-files switch is on, in the same syntax as `ignore`. While the switch is off these patterns hide paths; while it is on they do not and only `ignore` does. Empty by default; `.*` hides dot-files and dot-folders.",
    }),
  })
  .prefault({})
  .meta({ description: "Search: the search pane and the file and text pickers." });

type SearchConfig = z.infer<typeof searchConfigSchema>;

export const SEARCH_DEFAULT_CONFIG: SearchConfig = searchConfigSchema.parse(undefined);
