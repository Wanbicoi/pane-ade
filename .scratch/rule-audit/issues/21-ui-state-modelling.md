# 21: UI state modelling and component split

**What to build:** Panes keep one owner per fact and model loading, error and empty explicitly. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 06

**Status:** done

**Audit (2026-11-16, HEAD 4263b45; closed by commits b3fd71d..dfafca5, merged):** The agents list shows a retryable fetch error; the five prop-to-state effects are gone and the editor path reset is fixed; search, tasks, git, editor and explorer model loading/error/empty as unions. Explorer, search, terminal and image are split into hook + view. A live browser smoke test on `dev:local` passed the five scenarios (editor not dirty, typed path, dock-scoped keybinding, agents retry, pane states); the artifacts were not retained and the user waived a re-run, so no screenshot path is recorded.

- [x] No prop copied into state through an effect; resets use component keys
- [x] Loading, error and empty are one union in search, tasks, editor, explorer and git
- [x] The agents list shows a fetch error
- [x] Giant pane components split into hooks plus presentational views
- [x] Browser smoke test with the `ui` skill
- [x] `bun run verify` passes
