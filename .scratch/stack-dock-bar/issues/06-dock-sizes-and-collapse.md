# 06: Dock sizes and collapse

**What to build:** Each dock side can be resized and collapsed. Sizes persist in the dock's runtime record. A collapsed side leaves a thin strip that expands on click. A command, a palette entry and a widget toggle collapse for every side. Panes with the headerless fixed-size trait cannot be collapsed, so the bar never hides the controls that restore the others.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Dragging a side's handle resizes it within sensible bounds, and the size persists
- [ ] Collapsing leaves a strip; clicking the strip expands the side
- [ ] The collapse command and palette entry toggle all collapsible sides
- [ ] Collapsed state persists across reloads
- [ ] A side whose pane carries the fixed-size trait offers no collapse
- [ ] CSS hook scenarios render the strip and the collapsed state; `bun run verify` is green
