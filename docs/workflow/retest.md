# Retest in the UI

`verify` usually covers a change; one a user can see or touch (pane, shell chrome, command, bar) also gets a live check.

1. Invoke the `ui` skill, start the worktree's own `bun run dev` stack and open it through the skill. Done when a page snapshot prints. When the browser will not open, read its error (never discard output), fix the cause, and ask the user when you cannot: a retest without a live page is a blocker, never a skip.
2. Note the UI URL `bun run dev` prints as the _dev URL_. Done when the dev URL is noted and answers.
3. Leave the stack running through hand back: the hand-back's Try it section links the dev URL. Done when the dev URL still answers at hand back.
4. For a feature, drive the flow the plan's tree preview names. For a bug, repeat the reproduce run. Done when the flow works in the browser; a bug shows it no longer fails.
5. When the flow fails, fix the cause and fold the fix into its phase's commit (build). Done when the fix is in its phase's commit.
6. Add the failure to the session log (build). Done when the log lists it.
7. Drive the flow again. Done when the flow works.
8. When a fix went in, run `bun run verify` once after the last one (verify cadence, build). Done when it passes.
9. Name the screenshot folder `/tmp/ade/<session title>/`: the title of this chat session as the agents pane shows it, lowercased, with spaces as `-`. Create it with `mkdir -p`. Done when the folder exists.
10. Take a screenshot of each state the flow reaches to `/tmp/ade/<session title>/<state>.png` (the `ui` skill, Screenshot). Done when each state is on a screenshot as _evidence_ (a bug also gets its reproduce failure). Judge each state from the page snapshot, the DOM or the console, since reading an image is costly; open a screenshot only when those cannot tell the result, and say why in the session log.
11. With the browser on a state the change adds (hover, pressed, checked, disabled, empty, error), take its theme shots into `/tmp/ade/<session title>/<state>` (the `ui` skill, Screenshot). Done when every state the change adds is on a screenshot in each theme the shots take. Read these only on the same terms.
12. For each element the change styles, compare its measured size, spacing and state colours (`getBoundingClientRect`, `getComputedStyle`) with its reference and its siblings (build, Notes) in each theme the shots take, in every state (rest, hover, active, focused). Done when each matches, or differs only as the user asked.
