import type { PaneAdeTransaction } from "./schema.ts";

/**
 * One workspace-scoped write operation. The runner opens at most one
 * transaction; services use its handle for every statement and queue their
 * change notifications for after the commit.
 */
export interface WorkspaceOperation {
  /** Scopes whose locks this operation holds, sorted. */
  readonly scopes: readonly string[];
  /** Open the one transaction this operation may use. Throws on a second call. */
  transaction<T>(task: (trx: PaneAdeTransaction) => Promise<T>): Promise<T>;
  /** Run once after commit, keyed so two steps cannot notify the same scope twice. */
  afterCommit(key: string, task: () => void | Promise<void>): void;
}

/**
 * Serializes workspace operations by scope. `@pane-ade/layout` implements it; a
 * kernel service depends on this interface instead of that package.
 */
export interface WorkspaceOperationRunner {
  run<T>(
    scopes: readonly string[],
    task: (operation: WorkspaceOperation) => Promise<T>,
  ): Promise<T>;
}
