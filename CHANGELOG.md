# Changelog

Every release of pane-ade, newest first. `bun run release` writes each entry from the
conventional commits since the previous tag; do not edit an entry by hand.

## 0.1.0-beta.4 - 2026-12-21

### Fixes

- **loader:** bundle pane files in compiled programs

## 0.1.0-beta.3 - 2026-12-18

### Features

- **client:** rose fill app icon
- **host:** fetch the SSH helper from the release
- **client:** add pane-ade app icon
- **examples:** add the inbox user pane
- **acp:** fork action in the acp pane header
- **acp:** fork a chat's session with session/fork
- **ui:** add a Textarea primitive that grows with its text
- **cli:** ctl --field, target before the verb, ref icons
- **loader:** report icon names no theme defines
- **examples:** title scheduled jobs
- **examples:** add scheduled jobs pane
- **gen:** count an optional addition to a pane API declaration as a minor bump
- **gen:** fail verify when the pane API changes without a contract bump
- **sdk:** a pane declares its contract as major.minor
- **acp:** the subagent viewer drops its title and shows the description as the header tooltip
- **acp:** subagent state shows as an icon at the start of its line
- **loader:** userPane.reload says when src/shared or package.json need a restart
- **loader:** reload a user pane on demand with userPane.reload
- **release:** changelog is the one source of release notes, with migration steps and an upgrade notice
- **cli:** pane-ade bun runs the bun inside the binary; market installs use it
- **cli:** pane-ade ref groups the reference material; ref source writes this build's source
- **cli:** the binary carries the css-hooks pages; pane-ade css-hooks prints them
- **ctl:** every procedure describes itself; terminal.read gives plain output
- **cli:** pane-ade themes export copies the built-in themes as css files
- **config:** ship the themes in the binary and write a starter config on first run

### Fixes

- **docs:** demo timeline callback returns nothing
- **theme:** keep checked menu tick visible on the TUI highlight
- **shell,cli:** say why a pane was refused
- **acp:** the subagent viewer scrolls its transcript inside its pane
- **release:** notes checked before publish; the upgrade stays known until the next one
- **loader:** a user pane gets 30 s, not 8 s, to become ready
- review findings on pane-ade bun
- **acp:** decline an open question on any message, not only while busy
- review findings on the skill, the ctl test and the CLI flags
- **gen:** css-hooks skips its own generated module when it scans for variables
- **cli:** refresh the config folder's host packages at every server start
- **build:** embed the host packages' manifests with real dependency versions

### Refactors

- **loader:** drop the pane folder watcher; userPane.reload is the way to apply an edit
- **cli:** one commander definition gives the parsing, the help and the usage errors
- **loader:** the pane-ade skill is the only agent guide

## 0.1.0-beta.2 - 2026-12-15

### Fixes

- **release:** npm os field for Windows is win32, not windows

## 0.1.0-beta.1 - 2026-12-15

### Features

- **agents:** add pane-ade skill; drop customize and ctl skills

### Fixes

- **agents:** quote pane-ade skill description so its YAML parses
