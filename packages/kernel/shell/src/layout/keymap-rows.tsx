import { type KeymapConfig, List, ListItem } from "@pane-ade/ui";
import { getRuntime } from "@pane-ade/ui/host";
import type { ReactElement } from "react";

export interface KeymapEntry {
  readonly sequence: string;
  /** The chords still to type after the pending prefix, or the whole sequence when idle. */
  readonly keys: string;
  readonly command: string;
  readonly title: string;
  readonly scope: string | undefined;
}

function argIndex(args: Record<string, unknown>): string {
  const { index } = args;
  return typeof index === "number" ? ` #${index}` : "";
}

/** The title of every command in the running runtime, by id. Throws when no runtime has been created. */
export function commandTitles(): ReadonlyMap<string, string> {
  return new Map(getRuntime().commandMeta.map((command) => [command.id, command.title]));
}

// @unit client.keymap-entries Pick the bindings under a typed prefix, with their titles
// An empty prefix lists every binding under its whole sequence, the leader shown as `<leader>`.
// A prefix lists only the bindings that continue it, each under the chords still to type.
export function keymapEntries(
  config: KeymapConfig,
  titles: ReadonlyMap<string, string>,
  pending: string,
): readonly KeymapEntry[] {
  const entries: KeymapEntry[] = [];
  for (const [sequence, binding] of Object.entries(config.bindings)) {
    let keys: string;
    if (pending === "") {
      // @call client.display-sequence Show the leader as <leader> in the key cell
      keys = displaySequence(sequence, config.leader);
    } else if (sequence.startsWith(`${pending} `)) {
      keys = sequence.slice(pending.length + 1);
    } else {
      continue;
    }
    entries.push({
      sequence,
      keys: keys + (binding.args ? argIndex(binding.args) : ""),
      command: binding.command,
      title: titles.get(binding.command) ?? binding.command,
      scope: binding.scope,
    });
  }
  return entries;
}

// @unit client.display-sequence Format a key sequence for display
export function displaySequence(sequence: string, leader: string): string {
  return leader !== "" && sequence.startsWith(leader)
    ? `<leader>${sequence.slice(leader.length)}`
    : sequence;
}

interface KeymapRowsProps {
  entries: readonly KeymapEntry[];
}

export function KeymapRows({ entries }: KeymapRowsProps): ReactElement {
  return (
    <List>
      {entries.map((entry) => (
        <ListItem key={entry.sequence}>
          <code data-pane-ade-slot="keymap-keys">{entry.keys}</code>
          <span data-pane-ade-slot="keymap-command">{entry.title}</span>
          {entry.scope !== undefined && (
            <span data-pane-ade-slot="keymap-scope">{entry.scope}</span>
          )}
        </ListItem>
      ))}
    </List>
  );
}
