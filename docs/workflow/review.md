# Review

1. Read `.agents/skills/quick-review/SKILL.md`, spawn its subagent over the build's changes, and fix what it reports. Done when the subagent's own report shows no BLOCKER left; a self-review is not that report.
2. Fix every finding it reports. Done when no BLOCKER is left unfixed.
3. Run an _intent pass_ beyond the changed lines: compare the public symbols the build added with the plan's Surface. Done when each added symbol is folded into the seam or removed.
4. Grep the features the build touched for logic now present in two or more. Done when each duplicate is folded into the seam.
5. With every fix from points 1 to 4 folded in, run `bun run verify` (verify cadence, build). When it fails, fix the cause, fold the fix into its phase's commit (build) and rerun until it passes. Done when it passes.
6. Add each finding and failure from points 1 to 5 to the session log (build). Done when the log lists each.
