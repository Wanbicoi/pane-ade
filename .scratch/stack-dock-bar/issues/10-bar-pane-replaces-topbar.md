# 10: `bar` pane replaces the topbar

**What to build:** The fixed topbar becomes a `bar` pane type that holds the existing widgets in left, center and right regions, with the same widget registry and per-widget config validation. The default dock seeds a bar on the top side, using the headerless, fixed-size and not-closable traits. The old fixed topbar component and its config key are removed, and a config using the old key gets an error naming the new one. A user can place a second bar elsewhere, such as a status bar at the bottom.

**Blocked by:** 05, 09

**Status:** ready-for-agent

- [ ] A fresh install shows the same brand, workspaces, palette, pane menu, layout reset and connection widgets, now in a dock bar
- [ ] The widget registry, the string shorthand, id uniqueness and widget validation hooks keep working under the pane config
- [ ] Terminal and other feature topbar widgets still register and render in a bar
- [ ] A second bar can be configured on another side
- [ ] The old topbar component, `readTopbar` path and `ui.topbar` key are gone; the old key errors clearly
- [ ] Docs, the features tree and CSS hook scenarios are updated; `bun run verify` is green
