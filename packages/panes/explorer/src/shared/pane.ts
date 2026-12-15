import { rangeSchema } from "@pane-ade/contracts/git";
import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";

const explorerPaneConfigSchema = z.object({
  range: rangeSchema.nullish(),
  workspaceId: z.string().nullish(),
  root: z.string().min(1).nullish(),
});

type ExplorerPaneConfig = z.infer<typeof explorerPaneConfigSchema>;

export const explorerPaneDefinition: PaneDefinition<"explorer", ExplorerPaneConfig> = {
  type: "explorer",
  defaultConfig: {},
  configSchema: explorerPaneConfigSchema,
  singleton: true,
  traits: { narrow: true },
};
