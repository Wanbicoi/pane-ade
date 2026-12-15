import { z } from "zod";

export const explorerConfigSchema = z
  .strictObject({
    ignore: z.array(z.string().min(1).max(512)).max(200).default([]).meta({
      description:
        "Glob patterns for entries the explorer always hides, whether or not hidden files are shown. A pattern without a slash matches at any depth, a trailing `/` hides a whole folder, and a leading `!` brings a hidden entry back. Later patterns win, and these win over `hidden`. .gitignore files are never read.",
    }),
    hidden: z.array(z.string().min(1).max(512)).max(200).default([".*"]).meta({
      description:
        "Glob patterns for entries the explorer hides until the hidden-files toggle is on, in the same syntax as `ignore`. While the toggle is off these patterns hide entries; while it is on they do not and only `ignore` does. The default `.*` hides dot-files and dot-folders.",
    }),
    fetchSeconds: z.number().int().min(0).max(3600).default(60).meta({
      description:
        "How often the explorer fetches the workspace's git remote to refresh the branch's ahead/behind counts, in seconds. The git pane never fetches the same repository more than once a minute, and 0 reads the refs already on disk once without fetching.",
    }),
    changesPollSeconds: z.number().int().min(0).max(3600).default(5).meta({
      description:
        "How often, in seconds, the explorer asks git for the changed files while its git changes toggle (or a range) is on, so edits, new files, staging and commits show up without a reload. It skips a tick while the page is hidden. Each tick runs one `git status` per open pane, and 0 turns the polling off.",
    }),
  })
  .prefault({})
  .meta({ description: "The explorer pane's file tree." });

export type ExplorerConfig = z.infer<typeof explorerConfigSchema>;

export const EXPLORER_DEFAULT_CONFIG: ExplorerConfig = explorerConfigSchema.parse(undefined);
