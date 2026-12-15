# Clean up

1. In Claude Code, run `ExitWorktree` with `action: "keep"`: a worktree-isolated session cannot run git in the main checkout. Other agents stay where they are.
2. Merge from `/srv/shared/ade` with `git merge --ff-only <branch>`. When `--ff-only` refuses, `main` moved: return to hand back's rebase. Done when the branch is merged.
3. After the user approves and the branch is merged, run `bun scripts/dev/close-review.mjs '<the JSON line from hand back>'` (the server must still be running). It closes the `explorer` and `review` panes. Done when it prints its JSON line and the chat's nested tab has collapsed back to the chat.
4. Stop the `bun run dev` stack by the PIDs listening on its two ports (`ss -ltnp "sport = :<port>"` names them; `fuser` is not installed). Kill by PID only: `pkill -f` matches your own shell's command line. Done when no process listens on the stack's ports.
5. Remove the worktree and its branch (`ExitWorktree` with `action: "remove"`, or `git worktree remove` and `git branch -d` from the main checkout). Done when `git worktree list` no longer shows the worktree.
6. Check `surface.get` of the chat's workspace. Done when it shows no review tab.
