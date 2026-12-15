import { type Pane, type PaneSelection, selectionActionArgsSchema } from "@pane-ade/sdk";
import { fuzzyScore, type SearchProvider } from "@pane-ade/sdk/client";
import {
  clientState,
  fileWorkspaceId,
  notify,
  paneTitle,
  reportError,
  workbench,
} from "@pane-ade/ui";
import { openSession, sendPrompt } from "./api.ts";
import { usedMentions } from "./mention.ts";
import { allPanes } from "./panes.ts";
import { followSend } from "./send-follow.ts";
import { EMPTY_DRAFT, useAcpState } from "./state.ts";

/** The search kind that lists the open agent chats, for a quote to choose one. */
const ACP_CHAT_KIND = "acp-chat";

/** How far up the opened-by chain a quote looks for its chat; a chain is a few panes deep. */
const MAX_OPENED_BY_DEPTH = 8;

/** The note-box action of `acp.quoteSelection` that sends at once; the other, `add`, only adds. */
const SEND_ACTION = "send";

/** The picker row that starts a fresh chat instead of naming an open one. */
const NEW_CHAT = "new";
const NEW_CHAT_TITLE = "New agent chat";

// @unit acp.opening-chat Find the agent chat a pane was opened by, through the panes between
// A review opened beside a chat names the chat; a diff the review opened names
// the review, and so on up. A chat is never its own target: quoting a chat
// goes to another one the user picks.
/** @public Tested on its own: the routing rule a quote follows. */
export function openingChat(sourcePaneId: string, panes: readonly Pane[]): Pane | undefined {
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const source = byId.get(sourcePaneId);
  if (!source || source.type === "acp") return undefined;
  let next = source.openedBy;
  for (let depth = 0; next !== undefined && depth < MAX_OPENED_BY_DEPTH; depth += 1) {
    const pane = byId.get(next);
    if (!pane) return undefined;
    if (pane.type === "acp") return pane;
    next = pane.openedBy;
  }
  return undefined;
}

// @unit acp.format-quote Write a selection and its note as the text an agent reads
// A markdown quote headed by where the text came from, then the note. A quote of
// another chat also says how to read that chat's whole transcript, tool calls
// included, which the selected text leaves out.
/** @public Tested on its own: the text an agent reads. */
export function formatQuote(selection: PaneSelection, note: string): string {
  const lines = [`> From ${selection.cite}`];
  if (selection.file?.root !== undefined) lines.push(`> (in ${selection.file.root})`);
  lines.push(">", ...selection.text.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)));
  const chat = selection.data?.chatPaneId;
  if (typeof chat === "string") {
    lines.push(
      "",
      `The whole transcript: \`pane-ade ctl call acp.snapshot '{"paneId":"${chat}"}'\``,
    );
  }
  const comment = note.trim();
  return comment === "" ? lines.join("\n") : `${lines.join("\n")}\n\n${comment}`;
}

// @unit acp.chat-provider List the open agent chats, for a quote to pick one
// The pane that holds the selection is left out (`options.exclude`), so a quote of
// a chat goes to another chat.
export const acpChatProvider: SearchProvider = {
  kind: ACP_CHAT_KIND,
  mixed: false,
  fetchEmpty: true,
  debounce: 0,
  async fetch({ query, options }) {
    const exclude = options?.exclude;
    const statuses = useAcpState.getState().panes;
    const newScore = query === "" ? 0 : fuzzyScore(query, NEW_CHAT_TITLE);
    const newChat =
      newScore < 0
        ? []
        : [
            {
              key: `acp-chat:${NEW_CHAT}`,
              title: NEW_CHAT_TITLE,
              subtitle: "Starts a new session",
              score: newScore,
              value: NEW_CHAT,
              run: () => {
                void workbench
                  .open({ target: { kind: "pane", type: "acp" }, duplicate: true })
                  .catch((error: unknown) => reportError(error, { source: "acp.quoteSelection" }));
              },
            },
          ];
    const results = allPanes()
      .filter((pane) => pane.type === "acp" && pane.id !== exclude)
      .flatMap((pane) => {
        const title = paneTitle(pane);
        const status = statuses[pane.id]?.status;
        const subtitle = [status?.title, status?.agent]
          .filter((part): part is string => part !== undefined && part !== "")
          .join(" · ");
        const score = query === "" ? 0 : fuzzyScore(query, `${title} ${subtitle}`);
        if (score < 0) return [];
        return [
          {
            key: `acp-chat:${pane.id}`,
            title,
            ...(subtitle === "" ? {} : { subtitle }),
            ...(status ? { badge: status.state } : {}),
            score,
            value: pane.id,
            run: () => workbench.focusPane(pane.id),
          },
        ];
      });
    return { results: [...newChat, ...results] };
  },
};

// @unit acp.pick-chat Ask which agent chat a quote goes to, or start a new one
async function pickChat(sourcePaneId: string): Promise<Pane | undefined> {
  // @call ui.pick Let the user choose an open agent chat or a new one
  const chosen = await workbench.pick({
    kind: ACP_CHAT_KIND,
    options: { exclude: sourcePaneId },
  });
  const id = chosen?.value;
  if (id === NEW_CHAT) return openNewChat(sourcePaneId);
  return typeof id === "string" ? allPanes().find((pane) => pane.id === id) : undefined;
}

// @unit acp.new-chat Open a fresh agent chat beside the pane a quote came from
// The chat opens without focus, so the quote's toast brings it forward. The source
// pane opened it, so it shows under that pane like any pane another opened.
async function openNewChat(sourcePaneId: string): Promise<Pane | undefined> {
  // @call ui.open Open the chat as a split beside the source pane
  const opened = await workbench.open({
    target: { kind: "pane", type: "acp" },
    from: { paneId: sourcePaneId },
    placement: "split",
    duplicate: true,
    focus: false,
  });
  if (!opened.ok || opened.paneId === null) return undefined;
  const paneId = opened.paneId;
  return allPanes().find((pane) => pane.id === paneId);
}

// @unit acp.quote-selection Quote the selection of a pane into an agent chat, with a note
// The chat is the one the source pane was opened by, else the one the user picks.
// `add` appends the quote to the chat's message box, so several quotes can go in
// one message; `send` sends the box with this quote now. A toast names the chat
// and brings it forward.
export async function quoteSelection(args?: Record<string, unknown>): Promise<void> {
  const parsed = selectionActionArgsSchema.safeParse(args);
  if (!parsed.success) {
    reportError("acp.quoteSelection needs a selection", {
      severity: "warning",
      source: "acp.quoteSelection",
    });
    return;
  }
  const { selection, sourcePaneId, note } = parsed.data;
  const chat =
    // @call acp.opening-chat Find the chat the source pane was opened by
    openingChat(sourcePaneId, allPanes()) ??
    // @call acp.pick-chat Ask which chat when none opened it
    (await pickChat(sourcePaneId));
  if (!chat) return;

  const draft = useAcpState.getState().drafts[chat.id] ?? EMPTY_DRAFT;
  const before = draft.text.trimEnd();
  // @call acp.format-quote Write the quote and the note
  const quote = formatQuote(selection, note?.text ?? "");
  const text = before === "" ? quote : `${before}\n\n${quote}`;
  const title = paneTitle(chat);
  const open = { label: "Open", run: () => workbench.focusPane(chat.id) };
  if (note?.action === SEND_ACTION) {
    // @call acp.follow-send Bring the chat to its end as the quote goes
    followSend(chat.id);
    // @call acp.open-client Start the chat's session, so a fresh chat has one to send to
    const workspaceId = fileWorkspaceId(clientState(), chat);
    if (workspaceId !== null) await openSession(workspaceId, chat.id);
    // @call acp.prompt-client Send the message box with the quote
    sendPrompt(chat.id, text, usedMentions(text, draft.mentions), draft.images);
    useAcpState.getState().setDraft(chat.id, EMPTY_DRAFT);
    notify({ message: `Sent to ${title}`, severity: "info", action: open });
    return;
  }
  useAcpState.getState().setDraft(chat.id, { ...draft, text });
  notify({ message: `Added to ${title}`, severity: "info", action: open });
}
