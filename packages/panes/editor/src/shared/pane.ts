import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";

export const editorPaneConfigSchema = z.object({
  path: z.string().nullish(),
  line: z.number().optional(),
  col: z.number().optional(),
  wrap: z.boolean().optional(),
  vim: z
    .boolean()
    .optional()
    .meta({ description: "Edit with vim keys (modal editing). On unless set to false." }),
  vimClipboard: z.boolean().optional().meta({
    description:
      "With vim keys, a yank also copies to the system clipboard. On unless set to false; needs a secure origin (localhost or HTTPS).",
  }),
});

export type EditorPaneConfig = z.infer<typeof editorPaneConfigSchema>;

export const editorPaneDefinition: PaneDefinition<"editor", EditorPaneConfig> = {
  type: "editor",
  defaultConfig: {},
  configSchema: editorPaneConfigSchema,
  traits: { narrow: true },
};
