export interface PaneAdeCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export function paneAdeCommand(
  environment: Readonly<Record<string, string | undefined>>,
): PaneAdeCommand {
  const source = environment.PANE_ADE_SELF;
  if (source === undefined) return { command: "pane-ade", args: [] };

  const value: unknown = JSON.parse(source);
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((part): part is string => typeof part === "string" && part.length > 0)
  ) {
    throw new Error("PANE_ADE_SELF must be a non-empty JSON array of command arguments");
  }
  const [command, ...args] = value;
  if (command === undefined) throw new Error("PANE_ADE_SELF has no command");
  return { command, args };
}
