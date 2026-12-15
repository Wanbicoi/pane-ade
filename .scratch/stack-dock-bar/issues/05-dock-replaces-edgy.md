# 05: Dock replaces edgy

**What to build:** A dock of up to four sides (top, bottom, left, right) surrounds the workspace and persists across workspace switches. The dock config is an ordered array of sides with seed pane types; the order is corner priority, so the first side spans the full length, and the default order is top, bottom, left, right. Each side is a single stack, with the global header default and per-stack override. A global server-side runtime record is seeded once from config and then owns dock membership; a reset command re-seeds from config. A side with no panes renders nothing but keeps its priority slot. The old edgy config, parser and rendering are removed, and a config using the old key gets an error naming the new one. The migration moves panes the old edgy routing sent to a bar into the dock.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The dock config is validated, including side names, duplicate sides and unknown pane types
- [ ] The runtime record is created on first run from config and survives restarts; closed seeded panes stay closed
- [ ] A reset command re-seeds the dock from config
- [ ] The first-listed side spans the full length; reordering the config changes the corners
- [ ] Panes in the dock stay visible when the active workspace changes
- [ ] Edgy code, its config key and its TODO comments are resolved by the replacement, not deleted beforehand
- [ ] Existing edgy-routed panes appear in the dock after migration
- [ ] `docs/architecture.md`, `docs/placement.md`, the features tree and CSS hook scenarios are updated; `bun run verify` is green

## Implementation notes (deviations from the ticket)

- Panes the old edgy routing sent to a bar are **not** moved into the dock by a migration: the routing came from config, which a database migration cannot read. They stay ordinary panes of their workspace; the dock is seeded fresh from `layout.dock`.
- Dock panes live in the pane table under a reserved hidden scope row (`dock`), filtered out of the workspace list, because the pane table references workspaces. The dock record has its own table.
- A seed entry whose pane type is not registered is skipped (seeding happens once, so it cannot be retried later).
- Side sizes still persist in localStorage; ticket 06 moves them into the runtime record.
- Dock panes cannot be dragged yet (ticket 08) and cannot get a tab added beside them yet.
