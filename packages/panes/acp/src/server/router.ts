import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import {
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
      .input(acpOpenParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) => methods.open(input.workspaceId, input.paneId)),
    // @call acp.method-restart Serve a session restart
    restart: t.procedure
      .input(acpOpenParams)
      .output(acpSnapshotSchema)
      .mutation(({ input }) => methods.restart(input.workspaceId, input.paneId)),
    // @call acp.method-load Start an empty chat on an earlier session
    load: t.procedure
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
      .input(acpOpenParams)
      .output(z.string())
      .mutation(({ input }) => methods.dumpSnapshot(input.workspaceId, input.paneId)),
    // @call acp.session-list Serve a session list
    listSessions: t.procedure
      .input(acpPaneParams)
      .output(z.array(acpSessionInfoSchema))
      .query(({ input }) => acp.listSessions(input.paneId)),
    snapshot: t.procedure
      .input(acpPaneParams)
      .output(acpSnapshotSchema.nullable())
      .query(({ input }) => acp.snapshot(input.paneId)),
    // @call acp.session-prompt Send a prompt
    prompt: t.procedure
      .input(acpPromptParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.prompt(input.paneId, input.text, input.mentions, input.images);
        return null;
      }),
    cancel: t.procedure
      .input(acpPaneParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.cancel(input.paneId);
        return null;
      }),
    // @call acp.session-unqueue Drop a queued message
    unqueue: t.procedure
      .input(acpQueuedParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.unqueue(input.paneId, input.queuedId);
        return null;
      }),
    // @call acp.session-send-now Stop the turn and send a queued message next
    sendNow: t.procedure
      .input(acpQueuedParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.sendNow(input.paneId, input.queuedId);
        return null;
      }),
    // @call acp.session-read-image Read an image file the transcript names
    readImage: t.procedure
      .input(acpReadImageParams)
      .output(acpImageSchema)
      .query(({ input }) => acp.readImage(input.paneId, input.path)),
    // @call acp.session-answer Answer a permission prompt
    answer: t.procedure
      .input(acpAnswerParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.answer(input.paneId, input.entryId, input.optionId);
        return null;
      }),
    // @call acp.method-set-mode Switch the agent's mode
    setMode: t.procedure
      .input(acpSetModeParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await methods.setMode(input.paneId, input.modeId);
        return null;
      }),
    // @call acp.method-set-config-option Set one of the session options the agent offered
    setConfigOption: t.procedure
      .input(acpSetConfigOptionParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await methods.setConfigOption(input.paneId, input.configId, input.value);
        return null;
      }),
    // @call acp.service-subagent Read a subagent the chat's agent announced
    subagent: t.procedure
      .input(acpSubagentParams)
      .output(acpSubagentSnapshotSchema.nullable())
      .query(({ input }) => acp.subagent(input.paneId, input.sessionId)),
    // @call acp.service-cancel-subagent Ask a subagent to stop its work
    cancelSubagent: t.procedure
      .input(acpSubagentParams)
      .output(z.null())
      .mutation(async ({ input }) => {
        await acp.cancelSubagent(input.paneId, input.sessionId);
        return null;
      }),
    // @call acp.answer-question Answer or decline the agent's question
    answerQuestion: t.procedure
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
