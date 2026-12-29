import { z } from "zod";

export const FILE_LINK_PLACEMENTS = ["split", "follow"] as const;
export type FileLinkPlacement = (typeof FILE_LINK_PLACEMENTS)[number];

export const markdownConfigSchema = z
  .strictObject({
    fileLinks: z
      .strictObject({
        placement: z
          .enum(FILE_LINK_PLACEMENTS, {
            error: `must be one of ${FILE_LINK_PLACEMENTS.join(", ")}`,
          })
          .default("split")
          .meta({
            description:
              "Where a markdown file link opens: `split` beside the markdown, or `follow`, a tab on the stack of the file the last followed link opened, so a chain of links shares one stack (a split when the chain has no file yet).",
          }),
      })
      .prefault({})
      .meta({ description: "Links to files in a markdown view." }),
  })
  .meta({ description: "Markdown views: how the links in them open." });

export type MarkdownConfig = z.output<typeof markdownConfigSchema>;
