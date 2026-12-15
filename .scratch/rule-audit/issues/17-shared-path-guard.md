# 17: One workspace path guard; containment moved out of the SDK

**What to build:** Explorer, git and agents share one workspace lookup and path guard, owned where docs/placement.md says. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 02, 07

**Status:** done

**Audit (2026-11-16, HEAD 8f2f067; closed by commit 98e72c9, merged):** Containment lives in `kernel/workspace` (`paths.ts`) with a `WorkspaceLookup` interface; the SDK's fs paths module is deleted and only types remain. Explorer, git, tasks, search, agents, files, media and kernel-service use the one lookup. Guard tests cover root/sibling/`..`, symlink file/dir escapes, missing-vs-outside and unknown workspaces, plus a git `readDiff` escape test. Child-process features keep a lexical check because their published APIs accept absolute paths.

- [x] One guard and one lookup interface replace the copies
- [x] SDK no longer holds file-system containment policy
- [x] Existing path-escape tests pass against the single guard
- [x] `bun run verify` passes
