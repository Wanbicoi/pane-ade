---

name: quick-review
description: Review the changes made in this session (committed or not) against project rules, then fix the violations.
disable-model-invocation: true
---

# Quick review

A read-only subagent reviews the changes made in this session, committed or not, against project rules; you apply the fixes.

## Steps

1. Find the session base: the parent of the first commit you made in this session, or `HEAD` when you committed nothing. Recall it from the conversation and confirm with `git log --oneline`. When the session has no known base, ask the user.
2. Collect the session's files: every file you edited, created or committed this session. Done when the list is written down.
3. Run `git diff --stat <base> -- <files>`. With no changes, say so and stop.
4. Spawn one `quick-reviewer` subagent via the Agent tool with `subagent_type: "quick-reviewer"`, passing the brief below with `<base>` and `<files>` filled in.
5. Relay its findings grouped by severity, each with its relative path ending in `:line`. With no violations, say so and stop.
6. Fix every BLOCKER. Leave the fixes uncommitted, even when the reviewed changes were committed. Done when every BLOCKER is fixed or listed as skipped.
7. Regenerate the generated docs a finding touches.
8. Run `bun test` on the touched paths and `bun run verify --only typecheck`. Done when both pass.
9. Report fixed, skipped with reasons, and any failed check.

Guardrail: fix a tag BLOCKER (PJ-20) at its cause by refactoring, breaking changes included (PJ-17); never by only deleting the comment.

Guardrail: keep every TODO comment, whatever the finding, unless the user approved removing that TODO; skip the finding and say so.

## Subagent brief

> Review the changes made since commit `<base>` in the current checkout, committed and uncommitted, for project-rule violations. Read, never edit. Review only these files: `<files>`.
>
> 1. Get the changes: `git diff <base> -- <files>` (this covers commits and the working tree), plus those of `<files>` that are untracked, read in full.
> 2. Read `AGENTS.md` and `docs/rules/README.md`, then the rule files its table scopes to the changed code.
> 3. Read `docs/placement.md` and `docs/architecture.md` when files were added or moved or cross-package imports changed, and `docs/loader.md` when the loader or user features changed.
> 4. Check every changed file against every applicable rule and every `AGENTS.md` instruction.
> 5. Every rule is required, so every violation is a BLOCKER unless the code carries the exception comment the rule names. Never downgrade.
> 6. Comment tags (PJ-20, CM-13): every added or changed line that carries `HACK`, `NOTE`, `XXX` or `FIXME` in a comment, in code, tests, scripts or cdoc prose, is a BLOCKER, and so is a removed `TODO` the user did not approve (PJ-15). Moving an existing tagged comment without changing its text is not an addition. The fix is to refactor until the code needs no comment, not to delete the comment and keep the workaround.
> 7. Report only violations on changed lines; pre-existing issues are out of scope. `bun run verify` is the user's gate.
>
> Output: one line per finding, `[BLOCKER] RULE-ID — file:line — explanation and suggested fix`, quoting the rule briefly. End with the list of files checked. With no violations, reply "No violations found" plus that list.
