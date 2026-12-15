---

name: retro
description: Retrospective on a coding session. Finds environment improvements, builds the chosen ones in a worktree, and hands them back for review.
disable-model-invocation: true
---

# Retro

Suggests improvements to the coding agent's _environment_ from a session, then builds the ones the user picks in a worktree and waits for a verdict. The environment is what steers the next run: `AGENTS.md`, skills, docs, hooks, checks, tooling.

## Steps

1. Call the Skill tool with `writing-for-agents`. Done when its style guide is loaded.
2. Read the primary sources of the session the user names (default: the current one; session logs live on this machine). Done when you can name each point where the run slowed, erred or deviated.
3. Find candidates in these categories. Done when every category has a finding or a stated "nothing".
   - **Navigation**: the agent took long to find a file or fact; a hidden dependency between files. Fix: a _navigation pointer_.
   - **Automated checks**: a mistake a linter, type check, test or hook could catch. Read the repo's own check commands and CI first: a check that exists but sits unwired is the finding. A repo with no _guardrail_ is itself a finding.
   - **Coding standards**: the reviewer missed a mistake. A _mechanical_ violation (fixed pattern, banned API, file location) gets a deterministic check; reserve the standards docs for _judgement_ calls.
   - **Steering files**: `AGENTS.md` or `CLAUDE.md` is large, or carries what a standard or check should. Keep them to navigation pointers.
   - **Tool economy**: an expensive or token-inefficient call that a cheaper one replaces.
   - **No-ops**: steering lines that do not change behaviour against the default.
   - **Information access**: a crucial fact the agent could not reach (dev server logs, read-only third-party access).
4. Present the candidates in order of severity, each with the evidence from the session and the suggested fix. Implementation agents carry the most context pressure; the review agent the least, so standards belong to review.
5. Ask which candidates to build, with your question tool (multi-select). Done when the user has chosen.
6. Build the chosen candidates as in [the workflow build step](../../../docs/workflow/build.md): a worktree from `main`, one _atomic_ commit per candidate, `bun run verify` green. Skill and doc edits follow the `writing-for-agents` guide.
7. Hand back as in [the workflow hand-back step](../../../docs/workflow/hand-back.md): rebase, open the review tab, then write the message: a title, one line per candidate (the finding and what changed), `git log --oneline origin/main..HEAD`, and "Review it". Skip the Evidence, Try it and Config example sections unless a candidate changed UI or config.
8. Ask for the verdict with your question tool (Merge, Needs changes). On Needs changes, rework the commits and return to point 7.
9. On Merge, clean up as in [the workflow clean-up step](../../../docs/workflow/clean-up.md).
