import { type ConfigSection, parseWithSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";
import { LOG_LEVELS } from "@pane-ade/core/logger";
import { z } from "zod";

const levelSchema = z.enum(LOG_LEVELS);

const loggingSchema = z
  .strictObject({
    level: levelSchema.default("info").meta({
      description:
        "The least severe line kept: `debug`, `info`, `warn` or `error`. `PANE_ADE_LOG` overrides it for one run.",
    }),
    namespaces: z.record(z.string(), levelSchema).default({}).meta({
      description:
        'A level for one subsystem, by the name its lines carry in `ns`, for example `{ "server": "debug" }`. A pane package is named by its id.',
    }),
    maxBytes: z.int().min(1024).optional().meta({
      description:
        "How large `diagnostics.log` grows before it moves to `diagnostics.log.1`, which replaces the older one. Without it, 5 MiB.",
    }),
  })
  .prefault({})
  .meta({
    description:
      "How much the server and the panes write to `diagnostics.log` in the config folder.",
  });

type LoggingConfig = z.infer<typeof loggingSchema>;

// @unit config.parse-logging Validate the logging config section
// The section only picks how much is written and how large the file may grow; the log
// itself is the one file the loader and the panes also write to.
function parseLoggingConfig(raw: unknown): LoggingConfig | null {
  return parseWithSchema(loggingSchema, raw);
}

export const loggingConfigSection: ConfigSection<LoggingConfig> = zodConfigSection({
  globalOnly: true,
  key: "logging",
  schema: loggingSchema,
});

const DEFAULT_LOGGING_CONFIG: LoggingConfig = loggingSchema.parse({});

// @unit config.read-logging Read the logging section, or its defaults
// The loader validated the section, so a missing or unexpected one is the defaults.
export function readLoggingConfig(sections: Record<string, unknown> | undefined): LoggingConfig {
  return parseLoggingConfig(sections?.logging) ?? DEFAULT_LOGGING_CONFIG;
}
