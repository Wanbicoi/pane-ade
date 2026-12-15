# Atomic workspace writes

Status: proposed, 2026-11-16. Plan for rule-audit issue 03 (pane, layout and
workspace writes are atomic). Records the intended design and the order to build
it in, not current behavior.

## Goal

A failure part-way through a pane, layout or workspace change leaves the
database exactly as it was, and a stored layout that cannot be read is reported
instead of replaced. Concretely:

- One lock and one transaction per logical operation, owned by one place.
- Change notifications leave only after the commit, and not at all on failure.
- Process work (PTY kill/start) never happens inside a transaction.
- Corrupt stored JSON is an error, never `null`, never overwritten by the next
  write.
- The hidden dock scope cannot be removed like a workspace.

The audit in the issue was done by reading. Each phase below starts by
reproducing its finding with a failing test (GN-45), then fixes it.

## What is wrong today

### Multi-statement writes with no transaction

`grep` finds no `db.transaction()` call in the repo; the only mention is the
comment at `packages/apps/server/src/app.ts:551`. Every sequence below is
autocommit-per-statement, so a crash, an error or a thrown validation between
statements leaves partial state.

| Operation                      | Statements today                                                                                                                                | What a failure leaves behind                                                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Create pane                    | insert `panes` (`packages/kernel/layout/src/index.ts:196`), read `layout` (`:212`), write `layout` (`:220`)                                     | A pane row no tree references: invisible, unreachable, still closable only by id                                                                 |
| Split / add tab                | insert `panes` (`packages/kernel/layout/src/pane-ops.ts:73`), read layout (`:88`), write layout (`:91`)                                         | Same orphan pane                                                                                                                                 |
| Dock add tab                   | `layout.createPane` (`packages/kernel/layout/src/dock.ts:259`), then `placePane` (`:267`)                                                       | Pane in the dock scope but in no side stack; `load()` adopts it onto the first side (`:121-137`), so the tab silently appears in the wrong place |
| Remove pane                    | delete `panes` (`packages/kernel/layout/src/index.ts:425`), read layout (`:427`), write layout (`:432`)                                         | Tree keeps a dead pane id until some later write normalizes it; clients render a pane the DB no longer has                                       |
| Workspace → dock               | `removeFromTree` (`packages/kernel/layout/src/pane-ops.ts:209`), `reassignPane` (`:229`), dock write (`packages/kernel/layout/src/dock.ts:551`) | Pane owned by the dock but in no stack, or out of its old tree and still owned by the workspace                                                  |
| Dock → workspace               | `reassignPane` (`packages/apps/server/src/app.ts:326`), `attachToTree` (`:328`)                                                                 | Pane owned by the workspace but in no tree: invisible in both places                                                                             |
| Dock seed adoption             | `removeFromTree` (`packages/kernel/layout/src/dock.ts:233`), `reassignPane` (`:235`)                                                            | Same as workspace → dock                                                                                                                         |
| Dock reset                     | close each pane (`packages/kernel/layout/src/dock.ts:291`), delete record (`:293`), reseed (`:295`)                                             | Half a dock closed, or no record and orphaned dock panes until the next startup seed                                                             |
| Workspace ensure               | insert (`packages/kernel/workspace/src/index.ts:129`), maybe activate (`:142`), notify (`:145`)                                                 | Workspace exists with no active setting, or no notification                                                                                      |
| Workspace remove               | delete row (`packages/kernel/workspace/src/index.ts:154`), reparent children (`:156`), rewrite active setting (`:161`)                          | Children pointing at a missing parent (`parent_id` has no FK), or active id pointing at a deleted workspace                                      |
| Create workspace from template | N × `createPane` (`packages/apps/server/src/app.ts:458-473`) then `setLayout` (`:491`), compensated by `removeWorkspace` (`:426-432`)           | Compensation runs after partial panes exist and after hooks ran; it is a second multi-statement write                                            |

### A corrupt layout is turned into "empty", then overwritten

`getLayout` parses and swallows (`packages/kernel/layout/src/index.ts:449-453`):

```ts
try {
  return JSON.parse(row.root) as LayoutNode;
} catch {
  return null;
}
```

Two problems, not one:

1. `catch → null` (violates GN-30). A present but unreadable row is
   indistinguishable from "no layout yet".
2. `as LayoutNode` validates nothing. Valid JSON of the wrong shape
   (`{"type":"pane"}`) flows straight into the tree operations.

The next write then destroys the record: `createPane` appends to `null`
(`packages/kernel/layout/src/index.ts:218`), so the whole tree is replaced by a
one-pane stack while every other pane stays in `panes`, now unreachable.
`removePaneUnlocked` with a `null` root never repairs the row at all
(`:427-433`). `layoutNodeSchema` already exists
(`packages/kernel/core/src/schema.ts:59`) and is unused here.

The dock record has the opposite defect: `JSON.parse` with no guard
(`packages/kernel/layout/src/dock.ts:110`) and no shape check, so a corrupt
record throws on every read with a `SyntaxError` that names neither the record
nor the remedy.

### The dock scope can be removed as a workspace

`WorkspaceService.get`/`list` filter `DOCK_SCOPE_ID`
(`packages/kernel/workspace/src/index.ts:55`, `:70`), but `remove` does not
(`:153`). Removing `"dock"` deletes the dock's panes and layout through the FK
cascade (`packages/kernel/layout/src/migrations/0002_layout.ts:9`, `:22`) and
leaves the `dock` record pointing at pane ids that no longer exist. The tRPC
route passes any id straight through
(`packages/apps/composition/src/server/routers/kernel.ts:154`).

### Three independent locks, and one operation with none

- `Application.workspaceLock` — `packages/apps/server/src/app.ts:42`
- `LayoutService.lock` — `packages/kernel/layout/src/index.ts:88`
- `DockService.lock` — `packages/kernel/layout/src/dock.ts:70`

They guard the same rows. Nesting works today only because the instances
differ; the moment they become one instance, `app → layout` becomes a
self-deadlock. Nothing states which lock a new call must take, so
`DockService` takes only its own and then calls `LayoutService`, which takes the
other.

`reassignPane` (`packages/kernel/layout/src/pane-ops.ts:221-236`) takes **no
lock at all**: it reads the pane, updates `workspace_id`, and notifies both
scopes. Callers happen to hold the application lock, except `DockService`,
which holds only the dock lock. A concurrent `removePane` can delete the row
between its read and its update.

## Target invariants

1. **One mutex instance process-wide, one lock per scope per operation.**
   `WorkspaceOperations.run` is the only place a scope lock is acquired.
2. **One transaction per logical operation.** It is opened lazily, at most
   once, and a second open in the same operation throws.
3. **Services accept the transaction handle.** Inside an operation no statement
   uses `this.db`; reads use the same handle as writes.
4. **Events after commit.** Notifications are queued on the operation and
   flushed once per scope after the transaction commits; a failed operation
   emits nothing.
5. **Never hold a transaction across PTY or process work.** Close hooks,
   `start`/`restart` and feature process calls run under the lock, outside the
   transaction.
6. **Cross-scope operations take locks in a stable order.** Scopes are sorted
   and deduped; nesting an operation on a held scope throws instead of
   deadlocking.
7. **A corrupt stored layout throws and is never overwritten.** Parsing and
   shape both fail loudly; only an explicit reset writes over an unreadable
   row.
8. **The dock scope cannot be removed.**

## Design

### `PaneAdeExecutor` and `withTransaction` (`@pane-ade/db`)

```ts
// packages/kernel/db/src/schema.ts
export type PaneAdeTransaction = Transaction<PaneAdeSchema>;
export type PaneAdeExecutor = Kysely<PaneAdeSchema> | PaneAdeTransaction;
```

`packages/kernel/db/src/index.ts` gains `withTransaction(db, task)` for the few
call sites that are not workspace-scoped (migrations aside, none should remain
after phase 5; keep it for tests and for `WorkspaceOperations`).

### `WorkspaceOperations` (`@pane-ade/layout`)

One new file, `packages/kernel/layout/src/operations.ts`:

```ts
export interface WorkspaceOperation {
  /** Scopes whose locks this operation holds, sorted. */
  readonly scopes: readonly string[];
  /** Open the one transaction this operation may use. Throws on a second call. */
  transaction<T>(task: (trx: PaneAdeTransaction) => Promise<T>): Promise<T>;
  /** Run once after commit, keyed so two steps cannot notify the same scope twice. */
  afterCommit(key: string, task: () => void | Promise<void>): void;
}

export class WorkspaceOperations {
  constructor(db: PaneAdeDatabase, locks: KeyedMutex);
  run<T>(scopes: readonly string[], task: (op: WorkspaceOperation) => Promise<T>): Promise<T>;
}
```

`run` sorts and dedupes `scopes`, throws `PaneAdeError` when a scope is already
held (the reentrancy guard, which also catches the deadlock the shared mutex
would otherwise cause), nests `locks.run` in that order, runs `task`, then
flushes `afterCommit` callbacks in insertion order. `transaction` is
`db.transaction().execute`; when `task` throws, Kysely rolls back and the
callbacks are dropped.

`KeyedMutex` stays where it is (`packages/kernel/layout/src/mutex.ts`); one
instance is created in `packages/apps/server/src/services.ts` and owned by
`WorkspaceOperations`. Phases 3 and 4 hand that same instance to
`LayoutService` and `DockService` as they delete their own. The three fields at
`packages/apps/server/src/app.ts:42`,
`packages/kernel/layout/src/index.ts:88` and
`packages/kernel/layout/src/dock.ts:70` are deleted.

### What a mutator looks like afterwards

```ts
// LayoutService: the public method owns the operation for one scope, and
// createPaneIn is today's createPaneUnlocked taking the executor.
createPane(input: CreatePaneInput): Promise<Pane<string, unknown>> {
  return this.operations.run([input.workspaceId], (op) =>
    op.transaction(async (trx) => {
      const pane = await createPaneIn(trx, input);
      op.afterCommit(`layout:${input.workspaceId}`, () => this.notify(input.workspaceId));
      return pane;
    }),
  );
}
```

Cross-scope work composes the same way, with no second lock and no second
transaction:

```ts
// Application: one operation over both scopes.
return this.operations.run([source.workspaceId, target.workspaceId], (op) =>
  op.transaction(async (trx) => {
    // removeFromTree + reassign + attach, all on `trx`
  }),
);
```

Mutators that must run process hooks split the operation explicitly:

```ts
return this.operations.run([pane.workspaceId], async (op) => {
  await this.runPaneCloseHooks(pane);           // outside any transaction
  await op.transaction((trx) => removePaneIn(trx, pane.id));
});
```

`reassignPane` gains a precondition: both the pane's current scope and the
target scope must be in `op.scopes`, otherwise it throws. That closes the
unlocked path by construction.

## Migration sequence

Each phase is one or two commits, ends green on `bun run verify`, and keeps
every existing TODO comment (`packages/kernel/workspace/src/commands.ts:25`
stays untouched). No database migration and no config change: the schema
already cascades, and the fix is in how writes are sequenced.

### Phase 1 — transaction primitives

Files: `packages/kernel/db/src/schema.ts`, `packages/kernel/db/src/index.ts`,
new `packages/kernel/db/src/transaction.test.ts`.

Add `PaneAdeTransaction`, `PaneAdeExecutor`, `withTransaction`; test rollback, return
value and throw propagation against `:memory:`.

Risk: none behaviorally. Watch that `PaneAdeExecutor` does not become a second name
for `PaneAdeDatabase` at call sites; `PaneAdeDatabase` keeps meaning "the Kysely
instance".

### Phase 2 — one lock, no transaction yet

Files: new `packages/kernel/layout/src/operations.ts` +
`operations.test.ts`, `packages/kernel/layout/src/index.ts` (export),
`packages/apps/server/src/services.ts`, `packages/apps/server/src/app.ts`.

Construct the shared mutex and `WorkspaceOperations` in `createServices`, put
them on `PaneAdeServices`, and replace `Application.workspaceLock` and `runLocked`
(`app.ts:42`, `:276-282`) with `operations.run`. `LayoutService` and
`DockService` keep their own mutexes in this phase (the shared one is not handed
to them yet), so behavior is identical — same serialization, no atomicity — and
the point is that the application layer already routes through the one place.

Tests: two concurrent `createPane` calls on one workspace stay serialized; a
second `run` on a held scope throws.

Risk: `operations.run` is not reentrant. Any path that currently calls back
into the app while holding a lock (none today) would now throw. The throw is
intended and names the scope.

### Phase 3 — layout mutators in one operation

Files: `packages/kernel/layout/src/index.ts`,
`packages/kernel/layout/src/pane-ops.ts`,
`packages/apps/server/src/app.ts`, tests `layout.test.ts`, `tabs.test.ts`,
`transfer.test.ts`, `dock.test.ts`, `web-pane.test.ts` (27
`new LayoutService`/`new DockService` sites across those five files).

- `LayoutHost` (`pane-ops.ts:25-34`) holds `op` and the transaction handle
  instead of `db` and `lock`; every helper takes the handle.
- `createPane`, `splitPane`/`addTab` (`insertDuplicate`), `movePane`,
  `updatePane`, `removePane`, `removeFromTree`, `attachToTree`, `setLayout`
  each open one operation and one transaction.
- Reads inside a task (`listPanes`, `getLayout`, `getPane`) take the executor,
  so `setLayoutInternal` normalizes against panes read in the same transaction.
- `notify` moves behind `op.afterCommit`; the post-insert `getPane` reload
  (`index.ts:225`, `pane-ops.ts:96`) reads through the transaction.
- Delete `LayoutService.lock`; the public read methods keep using `db`.

Risk: a leftover `this.db` inside a task silently escapes the transaction and
looks correct until a rollback test fails. Mitigation: the phase's
failure-injection tests (below) are written first and each converted path has
one; a review pass greps for `this.db` in mutator bodies.

### Phase 4 — dock mutators and transfers

Files: `packages/kernel/layout/src/dock.ts`,
`packages/apps/server/src/app.ts`, tests `dock.test.ts`, `transfer.test.ts`,
`packages/apps/server/src/dock.test.ts`.

- `load(ex)`, `write(ex, state)`, `commit(op, sides)`; every mutator takes `op`.
- `seed` and `reset` run as `run([DOCK_SCOPE_ID], …)`. `reset` runs the close
  hooks under the lock and before the transaction, then deletes the record,
  creates the seeded panes and writes the record in one transaction.
- `addTab` creates and places in one transaction; the `load()` adoption of
  stackless panes (`dock.ts:121-137`) stays as a safety net for old data only.
- `movePane`, `sendToDock`, `movePaneToDock` (`app.ts:291-382`) each become one
  operation over the sorted `[workspaceId, DOCK_SCOPE_ID]`, with
  `reassignPane`'s scope precondition.
- Delete `DockService.lock`.

Risk: the deadlock guard now fires on any dock method that internally calls a
layout public mutator. Every internal call must be the `In(op, …)` form; the
compiler helps once the public forms require a fresh operation.

### Phase 5 — workspace mutators

Files: `packages/kernel/workspace/src/index.ts`,
`packages/apps/server/src/app.ts`, tests `workspace.test.ts`, `services.test.ts`.

- `ensure`, `remove`, `activate` take `op`; all statements use the transaction;
  `notify` after commit (one snapshot push instead of two).
- `remove` rejects `DOCK_SCOPE_ID` with an `PaneAdeError` naming the scope.
- `createWorkspace`/`applyTemplate`: the workspace insert and the template's
  panes and layout are one operation. Because the id does not exist yet, the
  operation takes a creation key derived from the resolved path
  (`create:<absolute path>`) so two concurrent creates of one path serialize;
  no other operation uses that key space. The `removeWorkspace` compensation
  at `app.ts:426-432` is deleted: rollback is the compensation.
- `removeWorkspace`: hooks under the lock, then one transaction that deletes
  the workspace (panes and layout cascade) and reparents children and fixes the
  active setting.

Risk: `ensure` currently activates and notifies before returning; a caller that
relies on two events (workspace added, then active changed) sees one. The
client re-reads the snapshot, so this should be invisible; a test asserts the
snapshot after a create.

### Phase 6 — corrupt layout and dock record

Files: `packages/kernel/layout/src/index.ts`,
`packages/kernel/layout/src/dock.ts`, `packages/kernel/core/src/schema.ts`
(only if a shared reader helper lands there), `packages/apps/server/src/snapshot.ts`,
`packages/kernel/protocol/src/push.ts`, tests.

- `getLayout` parses under `try/catch` and validates with
  `layoutNodeSchema.safeParse`; on either failure it throws
  `PaneAdeError("layout for workspace <id> is unreadable: <first issue>")`. `null`
  means "no row", nothing else.
- Every write path reads through `readLayoutForWrite`, so an unreadable row
  aborts the operation before any statement runs.
- Add `LayoutService.resetLayout(workspaceId)`: an explicit, single-statement
  recovery that deletes the row. `layout.set` (`routers/kernel.ts:134`) keeps
  its strict read, so it cannot be used to clobber a broken row by accident.
- `DockService.load` guards the parse and validates with `dockStateSchema`
  (`packages/kernel/core/src/schema.ts:70`), throwing an `PaneAdeError` that names
  the record.
- `buildSnapshot` (`packages/apps/server/src/snapshot.ts:19-22`) must not take
  the whole boot down: it catches a per-workspace layout error, omits that
  workspace's tree, and reports it in the snapshot so the client can offer the
  reset. This is a small protocol addition; see open question 2.

Risk: an existing database with a corrupt record (only reachable through the
bug) now refuses to start or to show that workspace. The recovery path
(`resetLayout`, dock reset) must ship in the same commit, and the error message
must name it.

### Phase 7 — failure-injection suite and docs

Files: the four layout test files, `packages/apps/server/src/dock.test.ts`,
`packages/apps/server/src/services.test.ts`, new
`packages/kernel/layout/src/atomicity.test.ts`, plus `docs/architecture.md`
and the generated `docs/features-tree.md`.

Land the full matrix below, regenerate `@unit` docs (`bun run docs:features`,
`bun run docs:check` for `@call` edits), and add one paragraph to
`docs/architecture.md` under "Services and feature processes": workspace
operations are the only writers of `panes`, `layout`, `dock` and `workspaces`;
a feature gets no transaction handle and must not write those tables.

## Test strategy

**Failure injection without a fake database.** SQLite can fail a statement at a
chosen point, so the tests exercise the real transaction:

```sql
CREATE TRIGGER fail_layout_write BEFORE INSERT ON layout
BEGIN SELECT RAISE(ABORT, 'injected'); END;
```

Install the trigger on the _second_ table an operation writes, call the
mutator, expect a rejection, drop the trigger, then assert the first table is
unchanged and no listener fired. This covers "between statements" exactly and
needs no production seam. `layout`, `dock`, `settings` and `workspaces` all
support triggers; a table written with `insert … on conflict do update` (the
layout and dock upserts, `settings`) needs a trigger on both `INSERT` and
`UPDATE` to fail either branch. For a failure that is not a statement (a JS step
throwing between writes) the same test can stub the one collaborator
(`dock.placePane`) with `spyOn` and assert rollback.

Matrix:

| Test                     | Injection point              | Assertion                                                     |
| ------------------------ | ---------------------------- | ------------------------------------------------------------- |
| create / split / add tab | trigger on `layout` insert   | no `panes` row; stored layout byte-identical; no notification |
| remove pane              | trigger on `layout` upsert   | pane row still present; layout unchanged                      |
| workspace → dock         | trigger on `dock` write      | pane still in its workspace and in its tree                   |
| dock → workspace         | trigger on `layout` write    | pane still in `dock` scope and in its side stack              |
| dock add tab             | trigger on `dock` write      | no new pane row                                               |
| dock reset               | trigger on `dock` insert     | old record and old panes intact                               |
| workspace remove         | trigger on `settings` update | workspace, panes and layout intact                            |
| template create          | trigger on `layout` insert   | no workspace row, no panes                                    |

Corrupt state:

- `layout.root` = `"{not json"` and `'{"type":"pane"}'`: `getLayout` throws an
  `PaneAdeError` naming the workspace; `createPane` on that workspace rejects; the
  `panes` table is unchanged and `layout.root` is byte-identical afterwards.
- Same for a corrupt `dock.root`: `dock.get()` throws a named error; the record
  is not rewritten.
- Dock-scope removal: `workspaces.remove(DOCK_SCOPE_ID)` throws; the `dock`
  record, dock panes and dock layout are all still there.
- `resetLayout` is the only call that replaces an unreadable row.

Concurrency:

- Two `createPane` calls on one workspace via `Promise.all`: both panes appear,
  `sort` is unique, the tree holds both.
- A pane move racing a close: the move either sees the pane or returns false;
  it never updates a deleted row (assert with the scope precondition throwing
  `PaneAdeError`).
- A transfer and a dock `placePane` on the same dock scope serialize; the final
  record contains the pane once.
- Nested `run` on a held scope throws rather than hanging (a timeout would be
  the failure signal).

Every test asserts observable outcomes (rows, events), not call counts (GN-40,
GN-43): no sleeps, no wall clock beyond the injected failure.

## Open questions

1. **Corrupt dock record at startup.** `createServices` seeds the dock before
   the server is up (`packages/apps/server/src/services.ts:83`). Throwing there
   refuses to boot. Options: fail with a message that names the recovery
   command, or log, keep the bad row aside and reseed. The plan assumes "fail
   with a named recovery", matching the layout rule, but this is a product call
   because it decides whether a damaged file can lock the user out.
2. **Surfacing a corrupt layout to the client.** The proposed default adds an
   error field to the snapshot so the shell can show "this workspace's layout
   is unreadable" with a reset action. The alternative is a warning in the log
   and an empty layout. Needs a decision because it is a protocol change and a
   UI surface.
3. **Close-hook failure semantics.** Today a throwing `onPaneClose` hook aborts
   the close before any DB write, so the pane stays. Keep that for `closePane`
   and `removeWorkspace` (a workspace whose PTY could not be killed is not
   deleted), or log and proceed? The plan assumes abort, which makes the
   operation honest but can strand a pane.
4. **Real cross-workspace pane moves.** `movePane` still rejects two different
   workspaces (`app.ts:313`). The stable-lock rule exists for workspace ↔ dock
   only. Confirm that a pane moving from workspace A to workspace B stays out
   of scope; if it lands later, the same operation shape covers it.

## Adjacent, deliberately not in this plan

- `getSetting` swallows a corrupt JSON value (`packages/kernel/db/src/index.ts:65-69`).
  Same class of bug as the layout read, different decision (a bad active
  workspace id could fall back to the first workspace instead of throwing).
- Feature-owned SQLite files (agents, terminal) are outside the main database
  and keep their own write discipline.
- `layout.set` has no client caller; it stays as the explicit recovery
  mutation rather than becoming an optimistic write path.
