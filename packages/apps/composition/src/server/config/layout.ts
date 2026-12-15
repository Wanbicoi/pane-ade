import {
  type ConfigSection,
  type DockConfig,
  dockConfigSchema,
  paneHeaderConfigSchema,
  stackConfigSchema,
} from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { z } from "zod";

const DEFAULT_DOCK = [{ side: "top", panes: [{ type: "bar" }] }] satisfies DockConfig;

const layoutSchema = z
  .preprocess(
    (raw) => raw ?? {},
    z
      .strictObject(
        {
          dock: dockConfigSchema.prefault(DEFAULT_DOCK),
          stack: stackConfigSchema.optional(),
          paneHeader: paneHeaderConfigSchema.optional(),
          // NOTE: A migration from the first dock shape. A schema cannot name the
          // replacement key, so the message is absolute and skips the path prefix.
          edgy: z
            .unknown()
            .refine((value) => value === undefined, {
              message: 'config "layout.edgy" was replaced by "layout.dock"',
              params: { absolute: true },
            })
            .optional(),
        },
        { error: "must be an object" },
      )
      .transform((value) => ({
        dock: value.dock,
        ...(value.stack === undefined ? {} : { stack: value.stack }),
        ...(value.paneHeader === undefined ? {} : { paneHeader: value.paneHeader }),
      })),
  )
  .meta({ description: "How the window is laid out: the dock and the defaults of its stacks." });

type LayoutConfig = z.output<typeof layoutSchema>;

// @unit config.parse-layout-section Validate the layout config section
// `dock` seeds the sides and `stack` holds the tab defaults. The
// legacy `layout.edgy` key is a migration message; a schema cannot name the
// replacement key, so it keeps an absolute issue.
export const layoutConfigSection: ConfigSection<LayoutConfig> = zodConfigSection({
  globalOnly: ["dock"],
  key: "layout",
  schema: layoutSchema,
});
