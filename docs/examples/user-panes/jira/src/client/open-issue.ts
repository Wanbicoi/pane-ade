import { linkOpenContext, type OpenRequest } from "@pane-ade/sdk/client";
import { reportError, workbench } from "@pane-ade/ui";

/**
 * The pane an issue is opened from, and how. `beside`: the detail pane it opened before shows the
 * issue (the kernel retargets it), or one splits beside it; the source keeps focus so the user can
 * go on browsing. `split`: always a new pane beside it. `tab`: a new tab in its stack.
 */
export interface OpenFrom {
  readonly paneId: string;
  readonly how: "beside" | "split" | "tab";
}

/** Open the detail pane of one issue. With no source (the command), it opens as a new pane. */
export function openIssue(key: string, from?: OpenFrom): void {
  workbench
    .open(openRequest(key, from))
    .catch((error: unknown) => reportError(error, { source: "jira.openIssue" }));
}

function openRequest(key: string, from: OpenFrom | undefined): OpenRequest {
  const target = { kind: "pane", type: "jira-detail", config: { issueKey: key } } as const;
  if (from === undefined) return { target, duplicate: true };
  const source = { paneId: from.paneId };
  switch (from.how) {
    case "beside":
      return { target, focus: false, from: source };
    case "split":
      return { target, duplicate: true, placement: "split", from: source };
    case "tab":
      return { target, duplicate: true, placement: "tab", from: source };
    default: {
      const unreachable: never = from.how;
      return unreachable;
    }
  }
}

/**
 * The issue key a command was given, as `key` in its arguments (a link pattern passes the matched
 * text there). Trimmed and upper-cased; undefined when no key is given, so the caller asks for one.
 */
export function issueKeyArg(args: Record<string, unknown> | undefined): string | undefined {
  const key = typeof args?.key === "string" ? args.key.trim().toUpperCase() : "";
  return key === "" ? undefined : key;
}

/**
 * The pane a link command was clicked in, and how the link places the issue beside it. A link
 * with no `sourcePaneId` (the command typed by hand) names no pane, so the issue opens with no source.
 */
export function linkFrom(args: Record<string, unknown> | undefined): OpenFrom | undefined {
  // The SDK reads the link's source and placement, so the link means the same here as anywhere.
  const { from, placement } = linkOpenContext(args);
  if (!from?.paneId) return undefined;
  return { paneId: from.paneId, how: placement === "split" ? "split" : "tab" };
}

/** Ask for an issue key and open its detail pane. An empty answer opens nothing. */
export async function pickIssue(): Promise<void> {
  const chosen = await workbench.pick({
    kind: "name",
    options: { default: "", placeholder: "Issue key, such as PROJ-123" },
  });
  const key = typeof chosen?.value === "string" ? chosen.value.trim().toUpperCase() : "";
  if (key !== "") openIssue(key);
}
