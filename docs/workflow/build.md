# Build

History stays _linear_: the branch is rebased onto the base before it merges (hand back), so the merge is a fast-forward. Every commit lands on `main` by fast-forward, so each is _green_ and revertable alone.

## Steps

1. Create a worktree and work inside it before the first edit. A new worktree branches from `origin/main`. Done when your shell is in the worktree.
2. When `git log --oneline origin/main..main` lists commits, run `git checkout -B <branch> main`: a fresh worktree can sit behind local `main`, and the checkout hook reinstalls packages. Done when the worktree's HEAD matches `main`.
3. For a bug, turn the reproduce run into a test that is red before the change and green after it. Done when the test is red.
4. Annotate as the plan's tree preview says, then run `bun run fix`. Done when the generated tree matches the preview.
5. Before each phase commit, run `bun run verify` in the worktree with the phase's changes in place. Done when it passes (the `(fail)` lines it prints last name any failing test) and the built tree matches the previewed one.
6. Commit once per phase, in the plan's order; the pre-commit hook finds the pass for the same files and exits at once. Done when each phase is one commit.
7. Run `git log --oneline main..HEAD`. Done when it lists one commit per phase.

## Notes

- In Claude Code, run one plain command per call and change files with Edit or Write: its worktree session's shell guard refuses compound commands (pipes or `&&` chains with `git`, heredocs, inline scripts). Other agents have no such guard.
- A phase is one _scope_: all the related changes for one slice of the work, together. Split phases only when the scope differs (a separate restructure, a separate feature, an unrelated area), never by kind of file or activity.
- Git plumbing, tests, docs, generated output (`bun run fix` output) and config ride in the phase whose code they cover. A bug's red test and its fix share one phase. Order the phases by dependency, so each is green alone.
- Let the pre-commit hook run on each commit.
- _Verify cadence_: while fixing, run `bun run verify --only <step>` for the failing step. Run the full `bun run verify` once per step (build, review, retest, hand back), after all of that step's fixes are in: each full run spends a minute of tests and holds the machine-wide queue other sessions wait on (tooling.md (./docs/tooling.md)).
- A visible change takes every value from its _reference_: the token or element that already plays the role (the pane header for a bar's height, an icon `Button` for a bar icon, the active workspace for an active mark). Apply it to each _sibling_ that shares the role (every bar entry, every active mark), in the shared theme unless the look is one theme's own. A value with no reference is a design choice: put it in the plan for approval.
- A request to remove space or a style scopes the change to what the user pointed at: measure each element that contributes, change only those, and name them in hand back.
- Fold fixes from review and retest into their phase's commit (fixup, autosquash).
- When the plan missed a step, add a phase to the Phases list, commit it, and report it.
- Report a test that fails on `main` too, and keep it out of every phase.
- From here to hand back, keep a _session log_: one entry per failure you hit (a failing `verify`, a review finding, a broken UI flow, a rebase conflict), each with what failed, why, and how you fixed it. Add the entry when you fix the failure. A command that exits non-zero (`bun run fix`, `verify`, a kill) is a failure: log it even when the cause lies outside the build.
