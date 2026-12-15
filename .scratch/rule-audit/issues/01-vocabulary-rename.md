# 01: Vocabulary rename: module to feature, notification to push

**What to build:** The SDK, kernel, composition, scaffold and docs use the glossary terms: feature (not module), push (wire messages, not notification), composition (not wiring), no widget. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately; best done first, it touches many files)

**Status:** done

**Audit (2026-11-16, HEAD d48600d; closed by commits aabb3c9..990223a, merged):** `module` is now `feature` across the SDK manifest, store/table/columns (`feature_kv`/`feature_id`), migration key, `@unit` ids and `wiring.*`→`composition.*`; wire notifications are `push`; widget vocabulary is `bar entry`. The scaffold, file-tree example, docs and generated css hooks were updated; no compatibility layer was kept. Genuine ES-module uses and non-wire domain change notifications were left, as reported.

- [x] Public SDK types, kernel store and table names, `@unit` ids, messages and comments use glossary terms
- [x] A scaffolded feature (`pane-ade new`) builds and loads against the new names
- [x] Generated docs and registry are regenerated (`bun run fix`)
- [x] `bun run verify` passes
