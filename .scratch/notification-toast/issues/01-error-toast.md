# 01: A failed action shows an error toast

**What to build:** A fire-and-forget tRPC mutation that fails shows a sticky, global toast in the bottom-right of the app. The toast has a one-line summary, a details toggle for the full cause chain, a count when identical failures repeat, and a dismiss button. It mounts even while the app is loading. Plain notification calls stay silent. This is the core mechanism every later feature ticket uses.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A failed `trpcSend` produces exactly one `role="alert"` toast with the server message; `trpcNotify` produces none
- [ ] `reportError` uses the outer error message for the summary and `errorMessage` for the details, capped at 200/4096 characters; the details button appears only when the two differ and exposes `aria-expanded`/`aria-controls`
- [ ] Identical failures coalesce with a visible `×N` count; a dismissed key is suppressed for one second; the fifth toast evicts the oldest overall
- [ ] The stack is global, newest last, dismissible per toast, mounted beside the app in `main.tsx`, and sits above the keymap overlay
- [ ] Structural CSS supplies a bottom-right default with no inline positioning, so custom CSS can move the stack
- [ ] The new slots are in a CSS-hooks scenario; store, component/ARIA, and `trpcSend` tests pass; `bun run verify` is green
- [ ] `notify` and `reportError` are exported from `@pane-ade/ui` with no SDK or protocol change
