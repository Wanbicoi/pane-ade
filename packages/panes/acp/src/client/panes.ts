import type { Pane } from "@pane-ade/sdk";
import { clientState, collectAllPanes, shellWorkspaceId } from "@pane-ade/ui";
import type { AcpAgent, AcpBackend, AcpStatus } from "../shared/index.ts";
import { acpPaneConfigSchema, DEFAULT_ACP_AGENT } from "../shared/pane.ts";

/** Every pane the client knows, in the kernel's order: the shell's workspace, the dock and the floats, the rest. */
export function allPanes(): Pane[] {
  const state = clientState();
  return collectAllPanes(
    state.workspaces,
    shellWorkspaceId(state),
    state.panesByWorkspace,
    state.surfacePanes,
  );
}

export interface Launch {
  agent?: AcpAgent;
  backend?: AcpBackend;
}

/**
 * NOTE: What a pane runs, `null` when its config does not parse, because a mistyped backend must
 * never pass for the default one.
 */
export function paneLaunch(pane: Pane): Launch | null {
  const config = acpPaneConfigSchema.safeParse(pane.config);
  if (!config.success) return null;
  const { agent, backend } = config.data;
  return {
    ...(agent === undefined ? {} : { agent }),
    ...(backend === undefined ? {} : { backend }),
  };
}

/** True while a session can list its earlier sessions: ready, or in the middle of a turn. */
export function statusCanList(status: AcpStatus | null | undefined): boolean {
  return (status?.state === "ready" || status?.state === "busy") && status.canList === true;
}

/** True while a chat can list its earlier sessions. */
export function canListSessions(pane: Pane, status: AcpStatus | null | undefined): boolean {
  return pane.type === "acp" && statusCanList(status);
}

export function launchKey({ agent, backend }: Launch): string {
  if (backend === undefined) return agent ?? DEFAULT_ACP_AGENT;
  const env = Object.entries(backend.env).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([backend.command, backend.args, env]);
}

export function sessionKey(launch: Launch, sessionId: string): string {
  return `${launchKey(launch)}:${sessionId}`;
}
