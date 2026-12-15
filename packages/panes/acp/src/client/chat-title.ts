import type { AcpStatus } from "../shared/index.ts";

// @unit acp.chat-title Name an agent chat by its session
// The agent's own title for the session; until it sends one, the agent's name; before the
// session starts, "agent chat".
export function chatTitle(status: AcpStatus | undefined): string {
  if (status?.title !== undefined && status.title !== "") return status.title;
  if (status?.agent !== undefined && status.agent !== "") return status.agent;
  return "agent chat";
}
