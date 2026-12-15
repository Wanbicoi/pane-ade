# Consult

Write the plan as a consultant, in glossary terms. Each point is one section of the plan:

1. **Intent:** three lines. _Request_: the user's words. _Intent_: the product need behind them, in glossary terms. _Seam_: the mechanism that serves it today, with the call sites from [understand](./understand.md).
2. **Fit:** the change _uses_, _extends_ or _restructures_ the seam. Ask the request again for a sibling pane: a right-shaped seam serves it with config or no edit, and a seam that needs another edit per feature is misplaced, so restructure.
3. **Options** (when Fit is _extends_ or _restructures_): _Minimal_, the smallest change that satisfies the request, and _Right-shaped_, the change that fits the seam. Each lists files touched, public surface delta and cost. Recommend one.
4. **Surface:** every new kernel or SDK symbol, with the intent it serves and the existing symbol it replaces, and the net count (+n/−m). A symbol that replaces none says why nothing overlaps.
5. **Config** (a new or changed key): the key as JSON, written as `docs/examples/pane-ade.example.json` will carry it, so the reader sees its shape before the build.
6. **Cause** (a bug only): the root cause from cause, and the structural change that removes it. A cause in the structure gets a restructure or refactor; the plan says which code moves or changes owner.
7. **Domains touched:** a table of `Domain | Files or packages | Why`, one row per domain the change reaches. A domain is a glossary term or app area: kernel/core, SDK contract, wire protocol, a named feature and its ports (`shared`, `server`, `client`), manifest or extension point, config, CSS hooks and themes (a pane UI plan names each new slot with its rule in every example theme and its scenario), backend (server, db, migrations), layout (dock, stack, pane). List only domains that change. Each row names where and why, one line, with no implementation detail.
8. **Behavior-tree preview:** the `@unit`s and `@call`s the change adds or alters (GN-52 to GN-54), drawn as a small tree rooted at the pane or unit it joins.
9. **Phases:** one line per phase, in commit order: its scope and its commit message. One phase is one commit (build) holding every related change (code, tests, docs); phases differ by scope only, never by kind of change.
10. **Risks:** boundaries it crosses (`docs/placement.md`), contract version bumps, anything that touches user features.
11. Check the plan. Done when every path in the table exists or is marked new, every value the new code reads (an address, an id, a path) names the call site that supplies it today, every row traces to a sentence of the request or to the cause, and every new public symbol names what it replaces or why nothing overlaps.
