import { readLoggingConfig } from "@pane-ade/composition/server";
import type { ConfigService } from "@pane-ade/config";
import { configureLogging } from "@pane-ade/core/logger";
import { diagnosticsLogPath, openLogFile } from "@pane-ade/loader";

// @unit server.apply-logging Set the levels and the log file's size from the logging section
// The log file itself is attached while panes load, before this config is read; this sets how
// much of it is kept and how large it may grow, and does so again when the config reloads. The
// result stops watching.
export function applyLogging(configService: ConfigService): () => void {
  const file = openLogFile(diagnosticsLogPath(configService.current().configDir));
  const apply = (): void => {
    const { level, namespaces, maxBytes } = readLoggingConfig(configService.current().sections);
    configureLogging({ level, namespaces });
    if (maxBytes !== undefined) file.setMaxBytes(maxBytes);
  };
  apply();
  return configService.onConfigChange(apply);
}
