---

name: restart
description: Rebuild and restart the running pane-ade server (`bun run start`).
disable-model-invocation: true
---

# Restart pane-ade

`bun scripts/dev/restart.ts` builds, then swaps the server. `--stop` only stops it; extra args go to `pane-ade`. The swap runs in its own session: it stops the old server, waits for port 4780 to free and starts a new one, with its log in `/tmp/pane-ade.log` and its pid in `/tmp/pane-ade.pid`.

1. When `PANE_ADE=1` is set you run in a pane under that server, and the restart ends your terminal and this session's shell. Tell the user the restart will cut you off and that they read `/tmp/pane-ade.log`. Done when the message is sent.
2. Run `bun scripts/dev/restart.ts`. A failed build leaves the old server running. Done when it prints `swap started`.
3. Check `ss -ltn 'sport = :4780'` and `/tmp/pane-ade.log`. Done when the port is listed and the log shows the server listening. When you were cut off at step 2, the user does this check.
