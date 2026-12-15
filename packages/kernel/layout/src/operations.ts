import { AsyncLocalStorage } from "node:async_hooks";
import { PaneAdeError } from "@pane-ade/core";
import {
  type PaneAdeDatabase,
  type PaneAdeTransaction,
  type WorkspaceOperation,
  type WorkspaceOperationRunner,
  withTransaction,
} from "@pane-ade/db";
import type { KeyedMutex } from "./mutex.ts";
import { assertTabsSeatedIn } from "./surface-nodes.ts";

class Operation implements WorkspaceOperation {
  readonly scopes: readonly string[];
  private opened = false;
  private readonly callbacks = new Map<string, () => void | Promise<void>>();

  constructor(
    scopes: readonly string[],
    private readonly db: PaneAdeDatabase,
  ) {
    this.scopes = scopes;
  }

  transaction<T>(task: (trx: PaneAdeTransaction) => Promise<T>): Promise<T> {
    if (this.opened) {
      throw new PaneAdeError(
        `workspace operation already opened its transaction (scopes: ${this.scopes.join(", ")})`,
      );
    }
    this.opened = true;
    return withTransaction(this.db, async (trx) => {
      const result = await task(trx);
      await assertTabsSeatedIn(trx, this.scopes);
      return result;
    });
  }

  afterCommit(key: string, task: () => void | Promise<void>): void {
    // A keyed set: two steps notifying the same scope leave one callback.
    this.callbacks.set(key, task);
  }

  async flush(): Promise<void> {
    for (const task of this.callbacks.values()) await task();
  }
}

/*
 * Serializes workspace writes by scope and runs each as one transaction. The
 * only place a scope lock is acquired.
 */
export class WorkspaceOperations implements WorkspaceOperationRunner {
  private readonly held = new AsyncLocalStorage<ReadonlySet<string>>();

  constructor(
    private readonly db: PaneAdeDatabase,
    private readonly locks: KeyedMutex,
  ) {}

  // @unit layout.workspace-operations-run Serialize an operation on its scopes and run it as one transaction
  // Scopes are sorted and deduped so a cross-scope operation cannot
  // wait on another in the opposite order. A task that asks for a scope this
  // async flow already holds throws instead of deadlocking on the shared mutex.
  run<T>(
    scopes: readonly string[],
    task: (operation: WorkspaceOperation) => Promise<T>,
  ): Promise<T> {
    const ordered = [...new Set(scopes)].sort();
    const held = this.held.getStore();
    for (const scope of ordered) {
      if (held?.has(scope)) {
        throw new PaneAdeError(
          `workspace operation already holds scope "${scope}"; run the step inside the operation`,
        );
      }
    }
    return ordered.reduceRight<() => Promise<T>>(
      (inner, scope) => () => this.locks.run(scope, inner),
      async () => {
        const next = new Set([...(held ?? []), ...ordered]);
        return this.held.run(next, async () => {
          const operation = new Operation(ordered, this.db);
          const result = await task(operation);
          // NOTE: Listeners react to a committed change; they are not part of it. Run
          // outside the held scopes so a projection that writes (a dock repair)
          // queues for the lock instead of throwing as a nested operation.
          await this.held.exit(() => operation.flush());
          return result;
        });
      },
    )();
  }
}
