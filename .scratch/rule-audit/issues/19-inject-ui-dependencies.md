# 19: Inject dependencies in the kernel UI

**What to build:** The client runtime, push, websocket and tRPC client are created and passed explicitly; the raw store is not part of the public surface. Decision needed on what user features use instead. Source: the rule audit of this branch (docs/rules). Findings were found by reading, so reproduce or re-check each before changing it.

**Blocked by:** 07

**Status:** done

**Audit (2026-11-16, HEAD 9bd9a4a; closed by commits 99be28c..62c009c, merged):** `createUiClient` builds the store, push, socket and tRPC client once in `main.tsx`; `ClientProvider`/`useClient`/`useClientState` expose it, and `@pane-ade/ui` no longer exports `useStore`, `push` or `socket`. `PaneAdeSocket.close()` is wired to App cleanup and covered by connect/close/reconnect tests. Features, the scaffold and the file-tree example use the published API; the decision is recorded in architecture/loader docs. `getRuntime()` remains for non-React kernel helpers but is no longer an import-time client.

- [x] No import-time singleton clients
- [x] Scaffold and example features read state through the published API
- [x] Websocket connection can be closed
- [x] `bun run verify` passes
