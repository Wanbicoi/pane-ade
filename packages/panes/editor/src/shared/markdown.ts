import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";

export const markdownPaneConfigSchema = z.object({
  path: z.string().nullish(),
});

export type MarkdownPaneConfig = z.infer<typeof markdownPaneConfigSchema>;

export const markdownPaneDefinition: PaneDefinition<"markdown", MarkdownPaneConfig> = {
  type: "markdown",
  defaultConfig: {},
  configSchema: markdownPaneConfigSchema,
  traits: { narrow: true },
};
