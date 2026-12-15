# 22: Accessibility pass

**What to build:** Every interactive element is reachable and named. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 21

**Status:** done

**Audit (2026-11-16, HEAD 8f2f067; closed by commits 6798532..7b32fec, merged):** The three `role="button"` divs are real buttons with sibling delete actions; icon-only controls have names, path inputs have labels, and errors are `role="alert"`. The dock handle resizes from the keyboard; tabs have roving tabindex, arrow/Home/End navigation, `aria-controls` and `tabpanel`; the keymap overlay is a focus-trapped dialog. Static-markup tests cover the structure.

- [x] Real buttons instead of role=button divs, with no nested interactive content
- [x] Icon-only buttons have an accessible name; inputs have labels; errors are announced
- [x] Dock resize handle works from the keyboard
- [x] Tablist and keymap overlay have proper roles and keyboard behavior
- [x] `bun run verify` passes
