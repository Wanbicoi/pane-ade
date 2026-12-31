import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import {
  acpForkedSessionSchema,
  acpImageSchema,
  acpSessionInfoSchema,
  acpSnapshotSchema,
  acpSubagentSnapshotSchema,
} from "../shared/contract/index.ts";
import {
  acpAnswerParams,
  acpAnswerQuestionParams,
  acpLoadParams,
  acpOpenParams,
  acpPaneParams,
  acpPromptParams,
  acpQueuedParams,
  acpReadImageParams,
  acpSetConfigOptionParams,
  acpSetModeParams,
  acpSubagentParams,
} from "../shared/params.ts";
import { type AcpMethodDeps, createAcpMethods } from "./methods.ts";

// @unit acp.trpc-router tRPC fragment for the ACP procedures
// `open` and `restart` start the session; `prompt`, `cancel` and `answer` drive
// a turn. What the agent does arrives on the `acp.*` pushes, not as a result.
function buildAcpRouter(deps: AcpMethodDeps) {
  // @call acp.methods Contribute the ACP handlers
  const methods = createAcpMethods(deps);
  const { acp } = deps;
  return t.router({
    // @call acp.method-open Serve a session start
    open: t.procedure
      .meta({
        description:
          "Starts the agent session of an existing agent chat pane, continuing its stored session when the agent can, and returns the snapshot. Returns the running session unchanged when one already runs; most other calls need this first.",
      })
      .input(acpOpenParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) => methods.open(input.workspaceId, input.paneId)),
    // @call acp.method-fork Serve a session fork
    fork: t.procedure
      .meta({
        description:
          "Forks the pane's session into a copy and returns the copy's id and directory; the caller opens it in a new chat. Refused when the agent cannot fork or the chat is mid-turn.",
      })
      .input(acpOpenParams)
      .output(acpForkedSessionSchema)
      .mutation(({ input }) => methods.fork(input.workspaceId, input.paneId)),
    // @call acp.method-restart Serve a session restart
    restart: t.procedure
      .meta({
        description:
          "Drops the pane's stored session and starts a fresh agent session, losing the current conversation. Returns the new snapshot.",
      })
      .input(acpOpenParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) => methods.restart(input.workspaceId, input.paneId)),
    // @call acp.ui-toggle Serve the cards toggle
    toggleCards: t.procedure
      .meta({
        description:
          "Turns the pane's cards (the agent's show_ui tool and its rule) on or off in its config, then starts the agent again on the same session so the change applies. Refused while a turn runs. Returns the new snapshot.",
      })
      .input(acpOpenParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) => methods.toggleCards(input.workspaceId, input.paneId)),
    // @call acp.method-load Start an empty chat on an earlier session
    load: t.procedure
      .meta({
        description:
          "Starts the pane on an earlier session from `listSessions` and saves it in the pane's config. Refused when the chat already has messages or the agent cannot load that session.",
      })
      .input(acpLoadParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) =>
        methods.load(input.workspaceId, input.paneId, {
          paneId: input.paneId,
          workspaceId: input.workspaceId,
          session: input.session,
          cwd: input.cwd,
          agent: input.agent,
          backend: input.backend,
        }),
      ),
    // @call acp.method-dump-snapshot Write the session snapshot to a file
    dumpSnapshot: t.procedure
      .meta({
        description:
          "Writes the pane's raw session snapshot as JSON under the host's pane-ade cache, overwriting the previous dump, and returns the file path. A debugging aid; needs a running session.",
      })
      .input(acpOpenParams)
      .output(z.string())
      .mutation(({ input }) => methods.dumpSnapshot(input.workspaceId, input.paneId)),
    // @call acp.session-list Serve a session list
    listSessions: t.procedure
      .meta({
        description:
          "Lists the agent's earlier sessions in every directory, newest first; empty when the agent cannot list them. Needs a running session.",
      })
      .input(acpPaneParams)
      .output(z.array(acpSessionInfoSchema))
      .query(({ input }) => acp.listSessions(input.paneId)),
    snapshot: t.procedure
      .meta({
        description:
          "Returns the pane's session as it is now: status, transcript entries, queue, modes and options. Null when the pane has no session; read this to see what the agent did after a prompt.",
      })
      .input(acpPaneParams)
      .output(acpSnapshotSchema.nullable())
      .query(({ input }) => acp.snapshot(input.paneId)),
    // @call acp.session-prompt Send a prompt
    prompt: t.procedure
      .meta({
        description:
          "Sends a user prompt to the pane's agent, which then acts with the user's permissions. While a turn runs the prompt is queued and sent when the turn ends. Returns at once; progress shows in `snapshot`. Needs a running session.",
      })
      .input(acpPromptParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.prompt(input.paneId, input.text, input.mentions, input.images);
        return null;
      }),
    cancel: t.procedure
      .meta({
        description:
          "Stops the running turn: cancels waiting permission prompts and questions and holds the queue until the next send. Does nothing without a turn.",
      })
      .input(acpPaneParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.cancel(input.paneId);
        return null;
      }),
    // @call acp.session-unqueue Drop a queued message
    unqueue: t.procedure
      .meta({
        description: "Drops a message waiting in the queue; an id that is gone is ignored.",
      })
      .input(acpQueuedParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.unqueue(input.paneId, input.queuedId);
        return null;
      }),
    // @call acp.session-send-now Stop the turn and send a queued message next
    sendNow: t.procedure
      .meta({
        description:
          "Stops the running turn and sends this queued message as the next prompt, which the agent then acts on with the user's permissions. When idle it sends the message at once.",
      })
      .input(acpQueuedParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.sendNow(input.paneId, input.queuedId);
        return null;
      }),
    // @call acp.session-read-image Read an image file the transcript names
    readImage: t.procedure
      .meta({
        description:
          "Returns the base64 bytes of an image file the transcript names. The browser's own plumbing for showing images; a caller should not need it.",
      })
      .input(acpReadImageParams)
      .output(acpImageSchema)
      .query(({ input }) => acp.readImage(input.paneId, input.path)),
    // @call acp.session-answer Answer a permission prompt
    answer: t.procedure
      .meta({
        description:
          "Answers a waiting permission prompt with one of the options the agent offered, or cancels it with `null`. Allowing lets the agent run the action with the user's permissions.",
      })
      .input(acpAnswerParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.answer(input.paneId, input.entryId, input.optionId);
        return null;
      }),
    // @call acp.method-set-mode Switch the agent's mode
    setMode: t.procedure
      .meta({
        description:
          "Switches the agent to one of the modes it offered (for example a permission mode) and keeps the pick in the pane's config. Any other id is refused.",
      })
      .input(acpSetModeParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await methods.setMode(input.paneId, input.modeId);
        return null;
      }),
    // @call acp.method-set-config-option Set one of the session options the agent offered
    setConfigOption: t.procedure
      .meta({
        description:
          "Sets one of the session options the agent offered (for example the model) and keeps the pick in the pane's config. An id or value the agent did not offer is refused.",
      })
      .input(acpSetConfigOptionParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await methods.setConfigOption(input.paneId, input.configId, input.value);
        return null;
      }),
    // @call acp.service-subagent Read a subagent the chat's agent announced
    subagent: t.procedure
      .meta({
        description:
          "Returns a subagent the chat's agent announced, with its transcript; null when the chat does not know it.",
      })
      .input(acpSubagentParams)
      .output(acpSubagentSnapshotSchema.nullable())
      .query(({ input }) => acp.subagent(input.paneId, input.sessionId)),
    // @call acp.service-cancel-subagent Ask a subagent to stop its work
    cancelSubagent: t.procedure
      .meta({
        description:
          "Asks a subagent to stop its work; the chat's own turn goes on. Refused unless the subagent advertised a cancel or when the session is not running.",
      })
      .input(acpSubagentParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.cancelSubagent(input.paneId, input.sessionId);
        return null;
      }),
    // @call acp.answer-question Answer or decline the agent's question
    answerQuestion: t.procedure
      .meta({
        description:
          "Answers a waiting question entry (the agent's question tool or an MCP form) or declines it. Answers that do not fit the form are refused, and the question keeps waiting.",
      })
      .input(acpAnswerQuestionParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.answerQuestion(input.paneId, input.entryId, input.reply);
        return null;
      }),
  });
}

type AcpRouter = ReturnType<typeof buildAcpRouter>;

// @unit acp.create-router Create the ACP tRPC router
export function createAcpRouter(deps: AcpMethodDeps): AcpRouter {
  // @call acp.trpc-router Build the ACP procedures
  return buildAcpRouter(deps);
}
