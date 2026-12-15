import { type ClientRuntime, useClientState } from "@pane-ade/ui";

// @unit client.bar-command-title Find the title of a command the client can run
export function commandTitle(runtime: ClientRuntime, command: string): string | null {
  const meta = runtime.commandMeta.find((candidate) => candidate.id === command);
  if (!meta || !(command in runtime.commands)) return null;
  return meta.title;
}

/**
 * NOTE: Re-render when the user commands change, so a button naming one enables once the
 * config that defines it arrives (the runtime registers them then, not at boot).
 */
export function useCommandsRevision(): void {
  useClientState((state) => state.config?.sections.userCommands);
}
