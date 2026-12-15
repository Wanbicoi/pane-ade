import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { terminalPaneDefinition } from "../shared/index.ts";
import { useTerminalState } from "./state.ts";

// @unit terminal.header-title Name a terminal by the title its shell sets, unless it has a configured title
// The title is the one the shell sets with OSC 0 or 2. A configured title keeps its name, and a
// user rename of the pane still wins over both.
export function terminalHeader(pane: Pane, shellTitle: string | undefined): PaneHeader | undefined {
  const { title } = parsePaneConfig(terminalPaneDefinition, pane.config);
  if (title !== undefined && title !== "") return undefined;
  if (shellTitle === undefined || shellTitle === "") return undefined;
  return { title: shellTitle };
}

/** The terminal's header, reading the title its shell last set. */
export function useTerminalHeader(pane: Pane): PaneHeader | undefined {
  const shellTitle = useTerminalState((state) => state.titles[pane.id]);
  // The runtime calls every header hook for every pane, so only a terminal answers.
  if (pane.type !== "terminal") return undefined;
  return terminalHeader(pane, shellTitle);
}
