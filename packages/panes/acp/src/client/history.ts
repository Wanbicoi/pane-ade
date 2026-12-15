import { fuzzyScore, type SearchProvider } from "@pane-ade/sdk/client";
import type { AcpSessionInfo } from "../shared/index.ts";
import { acpPaneConfigSchema } from "../shared/pane.ts";
import { listSessions } from "./api.ts";
import {
  allPanes,
  canListSessions,
  type Launch,
  launchKey,
  paneLaunch,
  sessionKey,
} from "./panes.ts";
import { useAcpState } from "./state.ts";

export const ACP_SESSION_KIND = "acp-session";

interface PickedSession extends Launch {
  sessionId: string;
  cwd: string;
}

export function isPickedSession(value: unknown): value is PickedSession {
  if (
    typeof value !== "object" ||
    value === null ||
    !("sessionId" in value) ||
    typeof value.sessionId !== "string" ||
    !("cwd" in value) ||
    typeof value.cwd !== "string"
  ) {
    return false;
  }
  const agent = "agent" in value ? value.agent : undefined;
  const backend = "backend" in value ? value.backend : undefined;
  return acpPaneConfigSchema.safeParse({ agent, backend }).success;
}

interface ListedSession {
  session: AcpSessionInfo;
  agent: string | undefined;
  launch: Launch;
}

interface ListSource {
  paneId: string;
  agent: string | undefined;
  launch: Launch;
}

interface SourceList {
  sources: ListSource[];
  unreadable: boolean;
}

function listSources(): SourceList {
  const statuses = useAcpState.getState().panes;
  const sources = new Map<string, ListSource>();
  let unreadable = false;
  for (const pane of allPanes()) {
    const status = statuses[pane.id]?.status;
    if (!canListSessions(pane, status)) continue;
    const launch = paneLaunch(pane);
    // NOTE: A config that does not parse is not the default backend; leave that chat out.
    if (launch === null) {
      unreadable = true;
      continue;
    }
    const key = launchKey(launch);
    if (sources.has(key)) continue;
    sources.set(key, { paneId: pane.id, agent: status?.agent, launch });
  }
  return { sources: [...sources.values()], unreadable };
}

function sessionTitle(session: AcpSessionInfo): string {
  return session.title !== undefined && session.title !== ""
    ? session.title
    : `Session ${session.sessionId.slice(0, 8)}`;
}

/** NOTE: The agent's own ISO stamp cut to the minute, so the row does not depend on the viewer's locale. */
function sessionTime(session: AcpSessionInfo): string | undefined {
  return session.updatedAt?.slice(0, 16).replace("T", " ");
}

function sessionFolder(session: AcpSessionInfo): string {
  return session.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? session.cwd;
}

function byUpdatedAt(a: ListedSession, b: ListedSession): number {
  const stamp = (entry: ListedSession): number => Date.parse(entry.session.updatedAt ?? "") || 0;
  return stamp(b) - stamp(a);
}

function openSessionKeys(): Set<string> {
  const statuses = useAcpState.getState().panes;
  const keys = new Set<string>();
  for (const pane of allPanes()) {
    const sessionId = statuses[pane.id]?.status?.sessionId;
    if (sessionId === undefined) continue;
    const launch = paneLaunch(pane);
    if (launch === null) continue;
    keys.add(sessionKey(launch, sessionId));
  }
  return keys;
}

// @unit acp.session-rows Turn every agent's earlier sessions into rows the search can show
// A row names the agent whose list it came from, then when and where the session ran, and
// hands back that agent's backend: a session id means nothing to another agent. An empty
// query keeps the newest first across every agent; a query ranks by title. Two chats on one
// backend list the same ids, so a session appears once. A session some pane already shows is
// marked "open": picking it goes to that pane.
/** @public Exported for its test. */
export function sessionRows(
  listed: readonly ListedSession[],
  query: string,
  open: ReadonlySet<string>,
): ReturnType<NonNullable<SearchProvider["search"]>> {
  const sessions = query === "" ? [...listed].sort(byUpdatedAt) : listed;
  const seen = new Set<string>();
  return sessions.flatMap(({ session, agent, launch }, index) => {
    const id = sessionKey(launch, session.sessionId);
    if (seen.has(id)) return [];
    seen.add(id);
    const title = sessionTitle(session);
    const score = query === "" ? 1000 - index : fuzzyScore(query, title);
    if (score < 0) return [];
    const time = sessionTime(session);
    const folder = sessionFolder(session);
    const subtitle = [agent, time, folder]
      .filter((part): part is string => part !== undefined)
      .join(" · ");
    const picked: PickedSession = {
      sessionId: session.sessionId,
      cwd: session.cwd,
      ...launch,
    };
    return [
      {
        key: `${ACP_SESSION_KIND}:${id}`,
        title,
        subtitle,
        ...(open.has(id) ? { badge: "open" } : {}),
        score,
        value: picked,
        run: () => undefined,
      },
    ];
  });
}

// @unit acp.session-provider List every ready chat's earlier sessions in the search pane
// Every chat that can list is asked, whichever workspace or dock it lives in; its agent lists
// every session it has, not only this folder's, and each row says which agent that is. One
// chat per backend is asked, since two chats on one backend list the same ids. A chat whose
// agent fails leaves the others' sessions on screen and marks the answer partial. It is only
// offered to a pick (not `mixed`), since a session means nothing outside the chats that would
// show it.
export const acpSessionProvider: SearchProvider = {
  kind: ACP_SESSION_KIND,
  mixed: false,
  fetchEmpty: true,
  async fetch({ query }) {
    const { sources, unreadable } = listSources();
    // @call acp.list-sessions-client List the agents' earlier sessions
    const answers = await Promise.allSettled(
      sources.map(async (source) => {
        const sessions = await listSessions(source.paneId);
        return sessions.map((session) => ({
          session,
          agent: source.agent,
          launch: source.launch,
        }));
      }),
    );
    const partial = unreadable || answers.some((answer) => answer.status === "rejected");
    const listed = answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
    return { results: sessionRows(listed, query, openSessionKeys()), partial };
  },
};
