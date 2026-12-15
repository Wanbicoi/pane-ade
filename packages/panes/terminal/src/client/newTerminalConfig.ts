import { PaneAdeError } from "@pane-ade/sdk";
import type { z } from "zod";
import { terminalPaneConfigSchema } from "../shared/pane.ts";

const launchArgsSchema = terminalPaneConfigSchema.pick({ argv: true, title: true, cwd: true });
type LaunchConfig = z.infer<typeof launchArgsSchema>;

/**
 * Build the config of a new terminal pane from the args of `pane.newTerminal`.
 *
 * A bar entry or a key binding may pass `argv` (the program and its arguments),
 * `title` and `cwd`; other keys are ignored. `cwd` falls back to the active
 * workspace's folder.
 */
export function newTerminalConfig(
  args: Record<string, unknown> | undefined,
  workspacePath: string | undefined,
): LaunchConfig {
  const parsed = launchArgsSchema.safeParse(args ?? {});
  if (!parsed.success) {
    throw new PaneAdeError(
      `pane.newTerminal args take argv (a list of strings), title and cwd: ${parsed.error.message}`,
    );
  }
  const { argv, title, cwd } = parsed.data;
  return {
    cwd: cwd ?? workspacePath,
    ...(argv === undefined ? {} : { argv }),
    ...(title === undefined ? {} : { title }),
  };
}
