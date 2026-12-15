import { type ConfigSection, parseWithSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { z } from "zod";

const userPanesSchema = z
  .strictObject({
    slots: z.record(z.string(), z.string().min(1, "must be a pane id")).default({}).meta({
      description: "Built-in pane id mapped to the id of the user pane that replaces it.",
    }),
    disabled: z
      .array(z.string(), { error: "must be an array of pane ids" })
      .default([])
      .meta({ description: "User pane ids that never load." }),
  })
  .prefault({})
  .meta({ description: "Which user panes fill a built-in slot, and which stay off." });

type UserPanesConfig = z.infer<typeof userPanesSchema>;

export const DEFAULT_USER_PANES_CONFIG: UserPanesConfig = userPanesSchema.parse({});

// @unit config.parse-user-panes Validate the userPanes config section
// `slots` picks which user pane fills a built-in slot; `disabled`
// turns user panes off. The section is read before the registries exist
// (the loader needs it), so parsing is also exported on its own.
export function parseUserPanesConfig(raw: unknown): UserPanesConfig | null {
  return parseWithSchema(userPanesSchema, raw);
}

export const userPanesConfigSection: ConfigSection<UserPanesConfig> = zodConfigSection({
  globalOnly: true,
  key: "userPanes",
  schema: userPanesSchema,
});
