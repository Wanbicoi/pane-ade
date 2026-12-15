import { type PaneDefinition, parseExternalUrl } from "@pane-ade/sdk";
import { z } from "zod";

/**
 * NOTE: The URL is normalized through the shared link policy, so a pane can
 * never persist a non-http(s) target or one with embedded credentials.
 */
export const webPaneConfigSchema = z.object({
  url: z
    .string()
    .nullish()
    .transform((url, ctx) => {
      if (url == null) return null;
      const normalized = parseExternalUrl(url);
      if (normalized === null) {
        ctx.addIssue({ code: "custom", message: "not an allowed external url" });
        return z.NEVER;
      }
      return normalized;
    }),
});

export type WebPaneConfig = z.infer<typeof webPaneConfigSchema>;

export const webPaneDefinition: PaneDefinition<"web", WebPaneConfig> = {
  type: "web",
  defaultConfig: { url: null },
  configSchema: webPaneConfigSchema,
};
