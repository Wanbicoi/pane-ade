import { errorMessage } from "@pane-ade/core";
import type { ServiceContract } from "../shared/contract.ts";

/*
 * NOTE: A conformance suite is the behavioral half of a contract. Types and schemas
 * say what crosses the wire; a suite says what the provider must do with it:
 * ordering, error behavior, edge cases. It is plain async code with no test
 * framework, so the same suite runs in `bun test` against a built-in and from
 * `pane-ade check-contract` against a user pane's provider.
 */

/** @public Contract for user panes. */
export interface ConformanceCheck<T, F> {
  name: string;
  /** Throws to fail. */
  run(service: T, fixture: F): Promise<void>;
}

/** @public Contract for user panes. */
export interface ConformanceSuite<T, F = undefined> {
  contract: ServiceContract;
  fixture?(): Promise<{ value: F; cleanup(): Promise<void> }>;
  checks: readonly ConformanceCheck<T, F>[];
}

/** @public The outcome of one check. */
export type ConformanceResult =
  | { name: string; ok: true }
  | { name: string; ok: false; error: string };

// @unit sdk.run-conformance Run a suite against a service and report each check
// Every check gets a fresh fixture, so one failure cannot poison the
// next. A check that throws fails; the runner never throws itself.
/** @public Contract for user panes. */
export async function runConformance<T, F>(
  suite: ConformanceSuite<T, F>,
  service: T,
): Promise<ConformanceResult[]> {
  const results: ConformanceResult[] = [];
  for (const check of suite.checks) {
    let fixture: { value: F; cleanup(): Promise<void> } | null = null;
    try {
      fixture = suite.fixture
        ? await suite.fixture()
        : // rules: TS-04 exception — a suite without `fixture` is used as `ConformanceSuite<T, undefined>`, and an absent optional property cannot narrow the type parameter `F`; remove when the suite type splits into fixture and no-fixture variants.
          { value: undefined as F, cleanup: async () => {} };
      await check.run(service, fixture.value);
      results.push({ name: check.name, ok: true });
    } catch (error) {
      results.push({ name: check.name, ok: false, error: errorMessage(error) });
    } finally {
      await fixture?.cleanup().catch(() => {});
    }
  }
  return results;
}
