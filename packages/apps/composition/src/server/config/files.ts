import type { ConfigSection } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { z } from "zod";

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

const filesSchema = z.preprocess(
  (raw) => raw ?? {},
  z
    .strictObject(
      {
        maxBytes: z
          .number("must be a number")
          .int("must be a whole number")
          .min(1, "must be at least 1")
          .default(DEFAULT_MAX_BYTES)
          .meta({
            description:
              "The largest file, in bytes, the editor, explorer and web pane may read or write. Larger files are refused with an error that names this key. Default is 10485760 (10 MiB).",
          }),
      },
      { error: "must be an object" },
    )
    .meta({ description: "File reads and writes." }),
);

type FilesConfig = z.output<typeof filesSchema>;

// @unit config.parse-files-section Validate the files config section
// `maxBytes` caps every file read and write the server serves.
export const filesConfigSection: ConfigSection<FilesConfig> = zodConfigSection({
  globalOnly: true,
  key: "files",
  schema: filesSchema,
});

// @unit config.read-files-max-bytes Read the largest file size from the files section
// The loader validated the section, so a missing or unexpected one falls back
// to the default.
export function readFilesMaxBytes(sections: Record<string, unknown> | undefined): number {
  return filesConfigSection.parse(sections?.files)?.maxBytes ?? DEFAULT_MAX_BYTES;
}
