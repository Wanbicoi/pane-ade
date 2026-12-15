# 03: Server request failures are logged

**What to build:** A failing tRPC procedure or REST data-plane request leaves a line in the server log with enough context to diagnose it, without dumping request inputs. Expected user failures are quieter than internal faults. A single dead WebSocket client cannot abort a broadcast to the others.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A tRPC failure logs path, code, HTTP status and the full error message; an `PaneAdeError` logs at warn, an internal error at error with a stack; the procedure input is not logged
- [ ] A thrown REST `PaneAdeError` returns 400 and logs at warn; any other throw returns 500 and logs at error
- [ ] One client whose `ws.send` throws is skipped for that frame, does not stop the other clients, and is closed after three failures
- [ ] Server tests cover the log levels, the REST status split, and the WebSocket guard; `bun run verify` is green
