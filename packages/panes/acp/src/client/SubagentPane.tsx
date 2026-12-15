import type { Pane } from "@pane-ade/sdk";
import { reportError } from "@pane-ade/ui";
import { type ReactElement, useEffect } from "react";
import { acpSubagentPaneConfigSchema } from "../shared/index.ts";
import { cancelSubagent, readSubagent } from "./api.ts";
import { SubagentView } from "./SubagentView.tsx";
import { useAcpState } from "./state.ts";
import { findSubagent, subagentViewState } from "./subagent-state.ts";

interface Props {
  pane: Pane;
}

const NO_ENTRIES: never[] = [];

// @unit acp.subagent-pane Show one subagent of an agent chat, read-only
// Showing the viewer reads the subagent once; what it does after that arrives on the chat's
// pushes, which the manifest keeps in the store. A closed chat takes its subagents with it.
export function SubagentPane({ pane }: Props): ReactElement {
  const config = acpSubagentPaneConfigSchema.safeParse(pane.config);
  const parentPane = config.success ? config.data.parentPane : "";
  const sessionId = config.success ? config.data.sessionId : "";
  const subagent = useAcpState((state) => findSubagent(state.subagents[parentPane], sessionId));
  const entries =
    useAcpState((state) => state.subagentEntries[parentPane]?.[sessionId]) ?? NO_ENTRIES;

  useEffect(() => {
    if (!config.success) return;
    // A reply that comes after the viewer moved on to another subagent is dropped, not written.
    let current = true;
    // @call acp.subagent-client Read the subagent and its transcript so far
    readSubagent(parentPane, sessionId)
      .then((snapshot) => {
        if (current && snapshot !== null) {
          useAcpState.getState().setSubagentSnapshot(parentPane, snapshot);
        }
      })
      .catch((error: unknown) => {
        if (current) reportError(error, { source: "acp.subagent" });
      });
    return () => {
      current = false;
    };
  }, [config.success, parentPane, sessionId]);

  return (
    <SubagentView
      paneId={pane.id}
      state={subagentViewState(subagent, entries)}
      onCancel={() => cancelSubagent(parentPane, sessionId)}
    />
  );
}
