import type { ConfigSection } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { z } from "zod";

const devSchema = z.preprocess(
  (raw) => raw ?? {},
  z
    .strictObject(
      {
        eval: z.boolean("must be true or false").default(false).meta({
          description:
            "Let `pane-ade eval` run code in an open browser tab, with the pane-ade UI SDK in scope. Off by default: the code runs with the same trust as `pane-ade ctl`, which any local caller already has.",
        }),
      },
      { error: "must be an object" },
    )
    .meta({ description: "Developer tools. Off unless a key here turns one on." }),
);

type DevConfig = z.output<typeof devSchema>;

// @unit config.parse-dev-section Validate the dev config section
// Every key defaults to off, so a missing section changes nothing.
export const devConfigSection: ConfigSection<DevConfig> = zodConfigSection({
  globalOnly: true,
  key: "dev",
  schema: devSchema,
});

// @unit config.read-dev-eval Read whether `pane-ade eval` may run code in the browser
// The loader validated the section; a missing one means the feature stays off.
export function readDevEval(sections: Record<string, unknown> | undefined): boolean {
  return devConfigSection.parse(sections?.dev)?.eval ?? false;
}
