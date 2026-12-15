import type { AcpCommand } from "../shared/index.ts";

// @unit acp.matching-commands Pick the commands a half-typed `/name` could mean
// The menu opens only while the whole draft is one `/word`: a slash inside a sentence is
// text. Names that begin with the word come first, then names that contain it. When the
// word is already a complete name and nothing else matches there is nothing left to
// complete, so Enter sends the command.
export function matchingCommands(draft: string, commands: readonly AcpCommand[]): AcpCommand[] {
  const typed = /^\/(\S*)$/.exec(draft);
  if (!typed) return [];
  const query = (typed[1] ?? "").toLowerCase();
  const begins = commands.filter((command) => command.name.toLowerCase().startsWith(query));
  const contains = commands.filter(
    (command) => !begins.includes(command) && command.name.toLowerCase().includes(query),
  );
  const matches = [...begins, ...contains];
  const only = matches.length === 1 ? matches[0] : undefined;
  return only?.name.toLowerCase() === query ? [] : matches;
}
