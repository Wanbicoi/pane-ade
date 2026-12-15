---

name: inspect-this-chat
description: Spawn a second agent in an inner tab of this pane, hand it the current chat session's transcript, and have it do the task the user states when invoking the skill.
disable-model-invocation: true
---

# Inspect this chat

The **target** is always the pane you run in (`PANE_ADE_PANE_ID`). Spawn a fresh agent in a new inner tab of it, hand it this chat's evidence, and have it do the **task** the user gave when invoking the skill (for example find a UI bug, review the chat, or summarize it). The task is the skill's argument; if none was given, ask once before anything else. Drive pane-ade through `pane-ade ctl`; read the `pane-ade` skill first if you have not. Work from what pane-ade holds, which is the same for every agent; an agent's own history files are an extra.

## Pin this pane

Done when you hold `PANE_ADE_PANE_ID`, its `type`, and its `config` (`agent` or `backend`, `cwd`, `session`).

Read `PANE_ADE_PANE_ID` from the env and find that pane in `pane-ade ctl call pane.list`. Do not ask the user which pane; the target is this one.

## Gather evidence

Done when you hold a snapshot file, and a session id or a note that none exists.

- **ACP pane:** `pane-ade ctl call acp.snapshot '{"paneId":"<id>"}'` saved to a file under `/tmp` is what pane-ade holds for the chat, whatever the agent. It is the transcript the investigator works from; for a render bug it is the data the pane drew from.
- **Terminal pane:** `terminal.start` on the pane id returns its scrollback (raw, escape codes included).
- **Session id:** `status.sessionId` in the ACP snapshot is the live one. `config.session` only seeds the first start and can name an older session. You also know your own ids: run `env | grep -iE 'pane_ade|session'`.
- **Agent history file:** optional extra. Look for the session id under that agent's own folder in `~` (`grep -rl <session> ~/.<agent>*`). Skip when nothing matches.

## Spawn the investigator

Done when `pane.list` shows the new pane inside this pane's tabs and it is running.

- **Placement:** `pane.addTab` with `paneId` set to this pane id (and the investigator's `type` and `config`), so the investigator is an inner tab beside this chat. Do not split.
- **Terminal agent:** `pane.create` type `terminal`, `config.argv` runs without a shell, e.g. `["<agent-cli>", "<prompt>"]`.
- **ACP agent:** `pane.create` type `acp` with `config.cwd`, plus `config.agent` or `config.backend` to choose the program. Then `acp.open '{"workspaceId":"<ws>","paneId":"<new>"}'` starts its session (a snapshot is `null` until then), and `acp.prompt '{"paneId":"<new>","text":"<prompt>","mentions":[],"images":[]}'` sends the prompt; `mentions` and `images` are required even when empty. Build the JSON with `bun -e 'console.log(JSON.stringify({...}))'` so quotes in the prompt survive.
- **Prompt** carries the target pane id, session id, snapshot path, history file if found, repo cwd, and the task in the user's words, verbatim. Point at the paths rather than pasting the data.

## Report

State the new pane id, the target pane id, and the evidence paths. Name anything missing or guessed.
