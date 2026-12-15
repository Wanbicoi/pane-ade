import { type ConfigSection, defaultHostSchema, LOCAL_HOST_ID } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { z } from "zod";

const DEFAULT_RECENT_LIMIT = 20;

const workspaceSchema = z.preprocess(
  (raw) => raw ?? {},
  z
    .strictObject(
      {
        recentLimit: z
          .number("must be a number")
          .int("must be a whole number")
          .min(0, "must be at least 0")
          .max(1000, "must be at most 1000")
          .default(DEFAULT_RECENT_LIMIT)
          .meta({
            description:
              "How many removed workspace paths the folder pick remembers for each host. 0 remembers none.",
          }),
        defaultHost: defaultHostSchema,
      },
      { error: "must be an object" },
    )
    .meta({ description: "Workspace behaviour." }),
);

type WorkspaceConfig = z.output<typeof workspaceSchema>;

// @unit config.parse-workspace-section Validate the workspace config section
// `recentLimit` caps the removed workspace paths remembered per host for the folder pick;
// 0 remembers none.
export const workspaceConfigSection: ConfigSection<WorkspaceConfig> = zodConfigSection({
  globalOnly: true,
  key: "workspace",
  schema: workspaceSchema,
});

// @unit config.read-default-host Read the host a new workspace gets from the workspace section
// A name that is not `local` and not in `hosts` is not checked here: adding a workspace
// on it fails with "host is not available", which says what to fix.
export function readDefaultHost(sections: Record<string, unknown> | undefined): string {
  return workspaceConfigSection.parse(sections?.workspace)?.defaultHost ?? LOCAL_HOST_ID;
}

// @unit config.read-recent-limit Read the remembered-workspace cap from the workspace section
// The loader validated the section, so a missing or unexpected one falls back
// to the default.
export function readRecentLimit(sections: Record<string, unknown> | undefined): number {
  return workspaceConfigSection.parse(sections?.workspace)?.recentLimit ?? DEFAULT_RECENT_LIMIT;
}
