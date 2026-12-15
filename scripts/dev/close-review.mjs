#!/usr/bin/env bun
// Undoes open-review.mjs: closes the review and explorer panes it made, so the chat's nested tab collapses back to the chat.
// Usage: bun scripts/dev/close-review.mjs '<the JSON line open-review printed>'
// Touches only the ids in that line.
import { ctl } from "./ctl.mjs";

let opened;
try {
  opened = JSON.parse(process.argv[2] ?? "");
} catch {
  opened = undefined;
}
if (!opened?.review || !opened.explorer) {
  console.error("usage: close-review.mjs '<JSON line from open-review.mjs>'");
  process.exit(2);
}

ctl("pane.close", { paneId: opened.explorer });
ctl("pane.close", { paneId: opened.review });

console.log(JSON.stringify({ closed: [opened.explorer, opened.review] }));
