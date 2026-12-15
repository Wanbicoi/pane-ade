# 02: Containment and size limits are correct

**What to build:** File reads and writes, the registry containment check and the origin check behave correctly at their edges and are tested. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** None (can start immediately)

**Status:** done

**Audit (2026-11-16, HEAD ca41ae5; closed by commit adfe0cf):** The PUT cap now counts bytes (content-length then `arrayBuffer().byteLength`) and writes the same bytes. `assertContractPure` uses separator-aware `relative` containment and lives in `scripts/gen/contract-purity.ts`. Tests cover path containment (root/sibling/..), multibyte write cap, symlink-escape writes and the allowed-origin table.

- [x] File size cap counts bytes, not characters
- [x] Registry containment rejects sibling folders such as a name sharing a prefix
- [x] Tests cover path containment, the write cap, symlink-escape writes and allowed-origin
- [x] `bun run verify` passes
