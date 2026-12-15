#!/usr/bin/env bun
// Opens the review tab beside the calling agent chat: the chat and a
// review/explorer pair become inner tabs of one nested layout tab. Both panes
// read the worktree through `root`, so the chat keeps its own workspace.
// Usage: bun scripts/dev/open-review.mjs <worktree> <branch> [range]
// Prints one JSON line: { chat, review, explorer }.
import { resolve } from "node:path";
import { ctl } from "./ctl.mjs";

const [worktreeArg, branch, range = "main...HEAD"] = process.argv.slice(2);
if (!worktreeArg || !branch) {
  console.error("usage: open-review.mjs <worktree> <branch> [range]");
  process.exit(2);
}

const chat = process.env.PANE_ADE_PANE_ID;
if (!chat) {
  console.error(
    "PANE_ADE_PANE_ID is unset: run from an agent chat, or ask the user for the chat pane id and set it.",
  );
  process.exit(2);
}

const worktree = resolve(worktreeArg);
const config = { root: worktree, range };

// NOTE: The review comes first: it gives the chat's stack the second tab `in-center` needs.
// `activate: false` on each call keeps the chat's tab showing while the review tabs arrive.
const silent = { activate: false };
// A tab records the chat as its opener, so both panes show an arrow back to it in their headers.
const review = ctl("pane.addTab", {
  paneId: chat,
  type: "review",
  config,
  ...silent,
}).id;
const explorer = ctl("pane.addTab", {
  paneId: chat,
  type: "explorer",
  config,
  ...silent,
}).id;
ctl("pane.move", { paneId: explorer, targetId: chat, zone: "in-center", ...silent });
ctl("pane.move", { paneId: review, targetId: explorer, zone: "nest", ...silent });
ctl("pane.renameLayoutTab", { paneId: explorer, title: `Review: ${branch}` });

console.log(JSON.stringify({ chat, review, explorer }));
