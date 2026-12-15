# 11: Fallback bar

**What to build:** When no dock holds a `bar` pane, because it was moved out, the runtime record was edited or the dock was reset badly, the shell renders a minimal built-in bar so the user is never locked out. It offers the palette and layout reset. The leader key and palette keybinding work regardless of any bar.

**Blocked by:** 10

**Status:** ready-for-agent

- [ ] With no bar in any dock, the fallback bar renders with the palette and layout reset controls
- [ ] Adding a bar pane back to a dock hides the fallback bar
- [ ] The leader key and palette open without any bar present
- [ ] A smoke or unit test removes every bar and checks the fallback; `bun run verify` is green
- [ ] CSS hook scenarios cover the fallback slot
