# Hand back

1. _Linearize_: run `git fetch origin`, then `git rebase origin/main` in the worktree (local `main` carries nothing the remote lacks, or rebase onto `main` when it is ahead). Resolve a conflict in the commit that caused it. Done when the rebase finishes.
2. When the rebase moved the base, rerun `bun run verify`; an autosquash onto the same base moves nothing. Done when it passes, or when the rebase left the base unmoved.
3. When it fails, fix the cause in the commit that caused it, add the failure to the session log (build) and rerun point 2. Done when it passes.
4. Report `git log --oneline origin/main..HEAD`. Done when it shows one commit per phase, no merge commits, no unmerged base.
5. When `PANE_ADE_PANE_ID` is unset (an agent started outside pane-ade), ask the user which pane is your chat with your question tool and export it as `PANE_ADE_PANE_ID`. Done when it is set.
6. Run `bun scripts/dev/open-review.mjs <worktree> <branch>` against the server your chat runs on (`PANE_ADE_URL` when set, else `PANE_ADE_HOST`/`PANE_ADE_PORT`; the default target). It opens the _review tab_: the chat and a `review` and `explorer` pair (range `main...HEAD`, both rooted at the worktree, in the chat's own workspace) sit as tabs of one nested layout tab, named `Review: <branch>`. Done when it prints a JSON line with `chat`, `review` and `explorer`; keep that line for clean up.
7. Check `pane-ade ctl call surface.get '{"surfaceId":"<workspace id>"}'` for the chat's workspace. Done when it shows the chat and the `Review: <branch>` layout tab as tabs of one nested layout tab.
8. Write the hand-back message from the _template_ below, filling every `<…>` and dropping a section marked _(when …)_ that does not apply. Fill Try it with the dev URL from retest, and the Session report with the session log (build). Done when no placeholder is left.
9. Ask for the verdict with your question tool (Merge, Needs changes). The user may ask follow-up questions first: answer them. When a follow-up requires changes, start again from [consult.md](./consult.md) and continue through the steps until the verdict is set.

## Response Template

```markdown
## <one-line title: what changed, in the user's terms>

**Intent:** <the product intent from Understand, one sentence>
**Result:** <what the user can now do, or for a bug what no longer fails, one sentence>

### Evidence

_(one block per state; a bug opens with its reproduce failure)_

**<state name>**
![<state name>](/tmp/ade/<session title>/<state>.png)

### Config example

_(when a config key changed: the plan's Config example, nothing else)_

### Commits

<output of `git log --oneline origin/main..HEAD`, one per phase>

### Review it

The _Review_ tab inside this chat's tab (an inner tab beside the chat), named `Review: <branch>`, lists every changed file; a click scrolls the review column to it.

### Try it

Open _<dev UI>_ (<the dev URL from retest>), then:

1. <step>
2. <step>
3. <expected result>

### Session report

_(one row per failure hit from build to hand back, from the session log; "Nothing failed." when the log is empty)_

| What failed                      | Why          | How it was fixed                       |
| -------------------------------- | ------------ | -------------------------------------- |
| <failing check, finding or flow> | <root cause> | <the fix, and the commit it went into> |

### Not covered

<anything skipped, left for later, or failing outside this build (a test that fails on `main` too), or "Nothing.">
```
