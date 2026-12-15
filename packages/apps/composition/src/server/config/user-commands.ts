import { type ConfigSection, type UserCommand, userCommandsConfigSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";

// The user's own commands. `loadConfig` drops the ones that cannot run, and the
// browser reads the rest to register them beside the panes' commands.
export const userCommandsConfigSection: ConfigSection<UserCommand[]> = zodConfigSection({
  key: "userCommands",
  schema: userCommandsConfigSchema.prefault([]),
});
