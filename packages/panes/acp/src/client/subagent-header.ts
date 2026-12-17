import type { PaneHeader } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { acpSubagentPaneConfigSchema } from "../shared/index.ts";
import { useAcpState } from "./state.ts";
import { findSubagent } from "./subagent-state.ts";

// @unit acp.subagent-header The subagent's description, as the tooltip of its pane header's title
// The description can be as long as the task the chat gave the subagent, so it is not drawn in the
// viewer; the header shows it on hover. A subagent without a description adds nothing.
export function useSubagentHeader(pane: Pane): PaneHeader | undefined {
  const config = acpSubagentPaneConfigSchema.safeParse(pane.config);
  const description = useAcpState((state) =>
    config.success
      ? findSubagent(state.subagents[config.data.parentPane], config.data.sessionId)?.description
      : undefined,
  );
  if (pane.type !== "subagent" || description === undefined) return undefined;
  return { hint: description };
}
