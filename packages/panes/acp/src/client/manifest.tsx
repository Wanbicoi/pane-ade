import type { ClientContext, ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { reportError, workbench } from "@pane-ade/ui";
import { z } from "zod";
import {
  acpCommandSchema,
  acpConfigOptionSchema,
  acpEntrySchema,
  acpManifest,
  acpModesSchema,
  acpStatusSchema,
  acpSubagentPaneConfigSchema,
  acpSubagentSchema,
  acpUsageSchema,
} from "../shared/index.ts";
import { AcpPane } from "./AcpPane.tsx";
import { useAcpHeader } from "./acp-header.ts";
import { chatTitle } from "./chat-title.ts";
import { acpSessionProvider } from "./history.ts";
import { newAcpConfig } from "./newAcpConfig.ts";
import { allPanes, canListSessions } from "./panes.ts";
import { acpChatProvider, quoteSelection } from "./quote-selection.ts";
import { SubagentPane } from "./SubagentPane.tsx";
import { forgetClosed, pickSession, resync } from "./session.ts";
import { useAcpState } from "./state.ts";
import { useSubagentHeader } from "./subagent-header.ts";
import { findSubagent, subagentTitle } from "./subagent-state.ts";

// @unit acp.pane-acp Agent chat pane #pane
const acpView: PaneView = {
  icon: "message-square",
  // @call acp.chat-title Name the chat by its session where no header shows it (search, citations)
  title: (pane) => chatTitle(useAcpState.getState().panes[pane.id]?.status ?? undefined),
  // @call acp.pane Chat with the agent behind the pane
  // @call acp.wire-pushes Follow the session as the agent works
  // @call acp.create-router Serve the session over tRPC
  // @call acp.report-agent-state Show the session in the agents pane
  // @call acp.pane-acp-header Show the session's title and its buttons in the pane header
  // @call acp.pane-acp-commands Commands
  View: ({ pane }) => <AcpPane pane={pane} />,
};

// @unit acp.pane-subagent Subagent viewer pane #pane
const subagentView: PaneView = {
  icon: "bot",
  // @call acp.subagent-title Name the viewer by the subagent's title
  title: (pane) => {
    const config = acpSubagentPaneConfigSchema.safeParse(pane.config);
    const listed = config.success
      ? findSubagent(
          useAcpState.getState().subagents[config.data.parentPane],
          config.data.sessionId,
        )
      : undefined;
    return listed === undefined ? "Subagent" : subagentTitle(listed);
  },
  // @call acp.subagent-header Show the subagent's description as the header's tooltip
  // @call acp.subagent-pane Show the subagent read-only
  View: ({ pane }) => <SubagentPane pane={pane} />,
};

const entryPush = z.object({ paneId: z.string(), entry: acpEntrySchema });
const statusPush = z.object({ paneId: z.string(), status: acpStatusSchema });
const commandsPush = z.object({ paneId: z.string(), commands: z.array(acpCommandSchema) });
const usagePush = z.object({ paneId: z.string(), usage: acpUsageSchema.nullable() });
const modesPush = z.object({ paneId: z.string(), modes: acpModesSchema.nullable() });
const configOptionsPush = z.object({
  paneId: z.string(),
  configOptions: z.array(acpConfigOptionSchema),
});
const entriesPush = z.object({ paneId: z.string(), entries: z.array(acpEntrySchema) });
const subagentsPush = z.object({ paneId: z.string(), subagents: z.array(acpSubagentSchema) });
const subagentEntryPush = z.object({
  paneId: z.string(),
  sessionId: z.string(),
  entry: acpEntrySchema,
});

// @unit acp.client Contribute the agent chat pane
// The pane shows a conversation the server owns: entries and status arrive as pushes
// and are kept in the store by pane id.
export const acpClientManifest: ClientManifest = {
  ...acpManifest,
  views: { acp: acpView, subagent: subagentView },
  paneHeader: { acp: useAcpHeader, subagent: useSubagentHeader },
  // @call acp.session-provider List earlier sessions in the search pane
  // @call acp.chat-provider List the open chats for a quote to pick one
  searchProviders: [acpSessionProvider, acpChatProvider],
  // @unit acp.pane-acp-commands Commands
  commandHandlers: {
    // @call acp.new-pane pane.newAcp — New agent chat pane
    // @unit acp.new-pane Create an agent chat pane
    "pane.newAcp": (args) => {
      // @call ui.open Create the agent chat pane, with args.backend when given
      void workbench.open({
        target: { kind: "pane", type: "acp", config: newAcpConfig(args) },
        duplicate: true,
      });
    },
    // @unit acp.cmd-history acp.history — open an earlier agent session in a pane
    "acp.history": () => {
      // Every chat that can list feeds the picker, so any one of them can ask; the palette has no
      // chat of its own, and the session opens in a new chat, never in one the user did not pick.
      const asker = allPanes().find((pane) =>
        canListSessions(pane, useAcpState.getState().panes[pane.id]?.status),
      );
      if (!asker) {
        reportError("Open an agent chat that can list sessions to pick an earlier one", {
          severity: "warning",
          source: "acp.history",
        });
        return;
      }
      // @call acp.history-picker Let the user pick an earlier session
      pickSession(asker).catch((error: unknown) => reportError(error, { source: "acp.history" }));
    },
    // @call acp.quote-selection acp.quoteSelection — Quote the selection into an agent chat
    "acp.quoteSelection": (args) => {
      quoteSelection(args).catch((error: unknown) =>
        reportError(error, { source: "acp.quoteSelection" }),
      );
    },
  },
  activate(ctx: ClientContext) {
    // @unit acp.apply-pushes Keep the store current from the session's pushes
    ctx.onPush("acp.entry", entryPush, ({ paneId, entry }) =>
      useAcpState.getState().upsertEntry(paneId, entry),
    );
    ctx.onPush("acp.status", statusPush, ({ paneId, status }) =>
      useAcpState.getState().setStatus(paneId, status),
    );
    ctx.onPush("acp.commands", commandsPush, ({ paneId, commands }) =>
      useAcpState.getState().setCommands(paneId, commands),
    );
    ctx.onPush("acp.modes", modesPush, ({ paneId, modes }) =>
      useAcpState.getState().setModes(paneId, modes),
    );
    ctx.onPush("acp.configOptions", configOptionsPush, ({ paneId, configOptions }) =>
      useAcpState.getState().setConfigOptions(paneId, configOptions),
    );
    ctx.onPush("acp.usage", usagePush, ({ paneId, usage }) =>
      useAcpState.getState().setUsage(paneId, usage),
    );
    ctx.onPush("acp.entries", entriesPush, ({ paneId, entries }) =>
      useAcpState.getState().setEntries(paneId, entries),
    );
    // The chat's subagents and their transcripts are kept by the same store, under the chat's id.
    ctx.onPush("acp.subagents", subagentsPush, ({ paneId, subagents }) =>
      useAcpState.getState().setSubagents(paneId, subagents),
    );
    ctx.onPush("acp.subagentEntry", subagentEntryPush, ({ paneId, sessionId, entry }) =>
      useAcpState.getState().upsertSubagentEntry(paneId, sessionId, entry),
    );
    // @call acp.resync-sessions Read the transcripts again
    ctx.onSnapshot(resync);
    // NOTE: A closed pane has no conversation to keep. `panes` is only the active workspace's,
    // so the check is against every pane the client knows, the dock's included.
    // @call acp.forget-closed-panes Drop what a closed pane left
    ctx.onPanesChanged(forgetClosed);
  },
};
