import type { PaneDefinition } from "@pane-ade/sdk";
import { z } from "zod";

const mediaPaneConfigSchema = z.object({
  path: z.string().nullish(),
  // A path on this server starts with one `/`: a browser reads `//host` and `/\host` as another host.
  url: z
    .string()
    .regex(/^(https?:\/\/|\/(?![/\\]))/, "an http(s) URL or a path on this server")
    .nullish()
    .meta({
      description:
        "Media to show that is not a workspace file: an http(s) address, or a path on this server such as a user pane's HTTP route. A path wins when both are set.",
    }),
  name: z.string().nullish().meta({
    description: "The name a URL source shows, in the title and header; a file shows its own name.",
  }),
});

type MediaPaneConfig = z.infer<typeof mediaPaneConfigSchema>;

/** Where a media pane's bytes come from: a workspace file, a URL, or nothing yet. */
export type MediaRef =
  | { kind: "file"; path: string }
  | { kind: "url"; url: string; name: string }
  | null;

function nameOfUrl(url: string): string {
  const last = url.split(/[?#]/)[0]?.split("/").filter(Boolean).pop();
  return last === undefined ? url : decodeURIComponent(last);
}

/** A config value that names something: set, and not the empty string. */
function given(value: string | null | undefined): value is string {
  return value !== undefined && value !== null && value !== "";
}

/** The source a media pane's config names. */
export function mediaRefOf(config: MediaPaneConfig): MediaRef {
  if (given(config.path)) return { kind: "file", path: config.path };
  if (given(config.url)) {
    const name = given(config.name) ? config.name : nameOfUrl(config.url);
    return { kind: "url", url: config.url, name };
  }
  return null;
}

export const imagePaneDefinition: PaneDefinition<"image", MediaPaneConfig> = {
  type: "image",
  defaultConfig: {},
  configSchema: mediaPaneConfigSchema,
  traits: { narrow: true },
};

export const videoPaneDefinition: PaneDefinition<"video", MediaPaneConfig> = {
  type: "video",
  defaultConfig: {},
  configSchema: mediaPaneConfigSchema,
  traits: { narrow: true },
};
