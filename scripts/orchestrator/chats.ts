#!/usr/bin/env bun
// Spawn Claude chat panes for the orchestrator agent (.claude/agents/orchestrator.md).
//
//   bun scripts/orchestrator/chats.ts slots
//   bun scripts/orchestrator/chats.ts spawn <taskId> < brief.txt
//
// `slots` prints `{"open":[paneId...],"free":n}`: the agent chat panes this orchestrator opened
// that are still open, and how many of MAX_CHATS slots are left. A closed pane frees its slot.
// `spawn` puts one chat pane in the "Orchestrator" tab, a tab of its own next to the orchestrator's
// tab, starts its session in the fwd agent on Haiku 5.5 and sends the brief from stdin. It prints
// `{"taskId","paneId"}`, or exits 2 when no slot is free.
import { resolve } from "node:path";
import { z } from "zod";
import { runCaptured } from "../lib/process.ts";

const CLI = resolve(import.meta.dir, "../../packages/apps/cli/bin/pane-ade.ts");
const MAX_CHATS = 3;
const TAB_TITLE = "Orchestrator";
const READY_ATTEMPTS = 60;
// The chats run on Haiku 5.5. `options.agent` is the session option the Claude adapter offers for
// the fwd persona; `options.model` is the model value it offers for Haiku 5.5, the orchestrator's own.
const CHAT_CONFIG = { agent: "claude", options: { agent: "fwd", model: "haiku" } };
const BRIEF_PREFIX = "I want: ";

const paneSchema = z.object({
  id: z.string(),
  type: z.string(),
  surfaceId: z.string(),
  openedBy: z.string().optional(),
});
export type Pane = z.infer<typeof paneSchema>;
const createdSchema = z.object({ id: z.string() });
const snapshotSchema = z.object({ status: z.object({ state: z.string() }) });

async function ctl<T>(path: string, input: unknown, schema: z.ZodType<T>): Promise<T> {
  const run = await runCaptured(["bun", CLI, "ctl", "call", path, JSON.stringify(input)]);
  if (!run.ok) throw new Error(`ctl ${path} failed: ${run.stderr.trim() || run.stdout.trim()}`);
  return schema.parse(JSON.parse(run.stdout));
}

/** The agent chats `ownId` spawned that are still open: acp panes whose opener is `ownId`. */
export function openedChats(ownId: string, panes: readonly Pane[]): string[] {
  return panes
    .filter((pane) => pane.type === "acp" && pane.openedBy === ownId)
    .map((pane) => pane.id);
}

async function waitUntilReady(paneId: string): Promise<void> {
  for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
    const { status } = await ctl("acp.snapshot", { paneId }, snapshotSchema);
    if (status.state === "ready") return;
    await Bun.sleep(1000);
  }
  throw new Error(`chat ${paneId} did not become ready`);
}

async function orchestrator() {
  const ownId = process.env.PANE_ADE_PANE_ID;
  if (!ownId)
    throw new Error("PANE_ADE_PANE_ID is not set: run inside a pane-ade chat or terminal");
  const panes = await ctl("pane.list", {}, z.array(paneSchema));
  const own = panes.find((pane) => pane.id === ownId);
  if (!own) throw new Error(`pane ${ownId} is not in pane.list`);
  return { ownId, surfaceId: own.surfaceId, open: openedChats(ownId, panes) };
}

/** The workspace a chat's session runs in: the orchestrator's own, or the open one when it sits in the dock or a float. */
async function sessionWorkspace(surfaceId: string): Promise<string> {
  if (!surfaceId.startsWith("dock:") && !surfaceId.startsWith("f_")) return surfaceId;
  const active = await ctl("workspace.active", {}, z.string().nullable());
  if (active === null) throw new Error("no workspace is open to run the chat in");
  return active;
}

async function spawnChat(taskId: string, brief: string): Promise<void> {
  const { ownId, surfaceId, open } = await orchestrator();
  if (open.length >= MAX_CHATS) {
    console.error(`no free slot: ${open.length} of ${MAX_CHATS} chats are open`);
    process.exit(2);
  }
  // The first chat is a tab of its own, next to the orchestrator's tab, so the orchestrator's tab
  // is never touched. The second nests onto it, which makes a layout tab that can be named; each
  // later chat goes to the right of the last one, inside that tab.
  let created: { id: string };
  if (open.length === 0) {
    created = await ctl(
      "pane.addTab",
      { paneId: ownId, type: "acp", config: CHAT_CONFIG, activate: false },
      createdSchema,
    );
  } else {
    created = await ctl(
      "pane.create",
      { surfaceId, type: "acp", config: CHAT_CONFIG, activate: false, openedBy: ownId },
      createdSchema,
    );
    const target = open.length === 1 ? open[0] : open.at(-1);
    const zone = open.length === 1 ? "nest" : "right";
    await ctl("pane.move", { paneId: created.id, targetId: target, zone }, z.unknown());
  }
  await ctl(
    "pane.renameLayoutTab",
    { paneId: open[0] ?? created.id, title: TAB_TITLE },
    z.unknown(),
  );
  await ctl(
    "acp.open",
    { workspaceId: await sessionWorkspace(surfaceId), paneId: created.id },
    z.unknown(),
  );
  await waitUntilReady(created.id);
  await ctl(
    "acp.prompt",
    { paneId: created.id, text: `${BRIEF_PREFIX}${brief}`, mentions: [], images: [] },
    z.unknown(),
  );
  console.log(JSON.stringify({ taskId, paneId: created.id }));
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "slots") {
    const { open } = await orchestrator();
    console.log(JSON.stringify({ open, free: MAX_CHATS - open.length }));
  } else if (command === "spawn" && args[0]) {
    await spawnChat(args[0], (await Bun.stdin.text()).trim());
  } else {
    console.error("usage: chats.ts slots | chats.ts spawn <taskId> < brief");
    process.exit(1);
  }
}
