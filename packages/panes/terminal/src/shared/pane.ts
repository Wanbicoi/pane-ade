import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";

export const terminalPaneConfigSchema = z.object({
  cwd: z.string().optional(),
  argv: z.array(z.string()).optional(),
  title: z.string().optional(),
  /** Free-form tags a pane puts on a pane it creates (tasks marks its runs); the terminal ignores them. */
  meta: z.record(z.string(), z.unknown()).optional(),
});

type TerminalPaneConfig = z.infer<typeof terminalPaneConfigSchema>;

export const terminalPaneDefinition: PaneDefinition<"terminal", TerminalPaneConfig> = {
  type: "terminal",
  defaultConfig: {},
  configSchema: terminalPaneConfigSchema,
  traits: { narrow: true },
};
