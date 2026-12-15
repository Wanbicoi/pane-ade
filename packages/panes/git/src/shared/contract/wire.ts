import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";
import { fileDiffSchema, filePatchSchema, gitChangesSchema, gitSyncStatusSchema } from "./types.ts";

/** The git service as it crosses a process boundary. Bump `minor` for additions, `major` for breaks. */
export const GIT_CONTRACT = defineContract({
  id: "git",
  version: { major: 4, minor: 0 },
  methods: {
    listChanges: {
      params: z.union([
        z.tuple([z.string(), z.string(), z.number()]),
        z.tuple([z.string(), z.string(), z.number(), z.string()]),
      ]),
      result: gitChangesSchema,
    },
    readFileDiff: {
      params: z.union([
        z.tuple([z.string(), z.string(), z.string()]),
        z.tuple([z.string(), z.string(), z.string(), z.string()]),
      ]),
      result: fileDiffSchema,
    },
    readFilePatch: {
      params: z.tuple([
        z.string(),
        z.string(),
        z.string(),
        z.object({
          range: z.string().optional(),
          ignoreWhitespace: z.boolean().optional(),
          fresh: z.boolean().optional(),
        }),
      ]),
      result: filePatchSchema,
    },
    compareFiles: {
      params: z.tuple([z.string(), z.string(), z.string()]),
      result: fileDiffSchema,
    },
    fetchStatus: {
      params: z.tuple([z.string(), z.string(), z.object({ fetch: z.boolean() })]),
      result: gitSyncStatusSchema,
    },
  },
});
