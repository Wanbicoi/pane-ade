---

name: ui
description: Inspect the pane-ade UI in a live browser via playwright-cli's headless Chromium. Use for "inspect the ui", "open the app in a browser", "test the floating panes", "screenshot the app".
allowed-tools: Bash(playwright-cli:_) Bash(curl:_)
---

# Inspect the pane-ade UI

`playwright-cli --help` lists the commands; this file holds what the help does
not say. Every command is a plain literal call, so a worktree-isolated session
may run it.

## Start the stack

1. Start the worktree's `bun run dev` stack (`docs/tooling.md`, Dev server). Done when it prints its UI URL.
2. Take the UI URL from the output as `<ui-url>`.

## Open

Every `playwright-cli` call in this file takes `-s=<session>`, where `<session>` is the worktree folder name (`main` in the main checkout). Without it, sessions running in parallel share one default browser and move it to each other's dev stack.

1. `playwright-cli -s=<session> open --browser=chromium <ui-url>`. Done when the page loads.
2. `playwright-cli -s=<session> resize 1400 900`.
3. `playwright-cli -s=<session> snapshot`. Done when it lists the page's refs.

- `--browser=chromium` selects the bundled browser; the default `chrome` channel is not installed here.
- Run from the repo or worktree root: snapshots land in its gitignored `.playwright-cli/`, and a directory you do not own fails with `EACCES`.
- Prefix each call with `timeout 30`; a hung page blocks 120 s otherwise, and a fresh `goto` recovers it.
- A middle click is `click <ref> middle` (`--button` is rejected).
- A worktree session's shell guard refuses `eval`, so use refs, `find` and screenshots there.

## Screenshot

1. Run `screenshot`; it prints a path. Omit `--filename`, or give a path under `.playwright-cli/` or an absolute path outside the repo (the workflow uses `/tmp/ade/<session title>/`), because a bare filename lands in the worktree root as an untracked file.
2. Read the screenshot to see the page. Done when you can describe the state it shows.
3. For theme shots, run `bun run shots:themes <out-dir> --session <session>` with the browser on the state to show. It shoots three themes (minimal light, minimal dark, tui rose-pine-dawn); add `--all` for every example theme. Done when the directory holds one file per theme.

## Terminal links (when you test a terminal link)

The snapshot cannot see xterm's canvas.

1. `pane.create` a terminal through `pane-ade ctl`.
2. `terminal.input` a script that prints the link text. Done when the text shows in the terminal.
3. `screenshot` to find the pixel position of the link's own text.
4. Send the modified click: `keydown Control`, `mousemove`, `mousedown`, `mouseup`, `keyup Control`.
5. Read the outcome from `tab-list` (a browser tab) or `pane.list` (a pane). Done when it shows the link opened or not.

## Close

1. Exercise the interactions. Done when `console` is clean and every remaining error is explained.
2. `playwright-cli -s=<session> close` ends the browser.
3. Stop the stack you started.
