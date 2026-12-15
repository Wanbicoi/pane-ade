# 03: Header position

**What to build:** A stack's tab header can sit on the top, bottom, left or right. A global config key sets the default for new stacks. Each stack can store its own override, and a command changes one stack's position at runtime. A left-tabbed explorer next to top-tabbed editors works.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] A config key sets the default header position; an invalid value gives a clear config error
- [ ] A stack without an override uses the current default
- [ ] A command and palette entry set a per-stack override, which persists
- [ ] The header lays out correctly in all four positions, including vertical tabs
- [ ] CSS hook scenarios render each position; `bun run verify` is green
