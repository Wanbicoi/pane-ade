/*
 * The wire shape of a service. A service's TypeScript interface is what
 * consumers call; its contract is what crosses a process boundary: one entry
 * per method (positional params as a tuple, plus the result) and one per event.
 * Schemas are structural: a zod schema satisfies `Schema`, and so does any
 * other implementation of `safeParse`.
 */

/** @public Contract for user panes. */
export interface Schema<T> {
  safeParse(raw: unknown): { success: true; data: T } | { success: false; error?: unknown };
}

type Exposure = "client" | "service" | "both";

/** @public Contract for user panes. */
export interface ContractMethod {
  /** NOTE: Positional arguments, as a tuple. Everything must survive JSON. */
  params: Schema<readonly unknown[]>;
  result: Schema<unknown>;
  exposure?: Exposure;
  /**
   * The implementation takes an `AbortSignal` as its last argument. Callers pass a
   * signal as the last argument; it travels as a cancel request and the serving
   * side hands the implementation a signal that fires on it.
   */
  cancellable?: boolean;
}

/** @public Contract for user panes. */
export interface ContractEvent {
  /** Name of the implementation method that subscribes: `onOutput(handler)`. */
  subscribe: string;
  payload: Schema<unknown>;
}

/** @public Contract for user panes. */
export interface ServiceContract {
  id: string;
  /** Additive changes bump `minor`; breaking changes bump `major`. */
  version: { major: number; minor: number };
  methods: Readonly<Record<string, ContractMethod>>;
  events?: Readonly<Record<string, ContractEvent>>;
}

// @unit sdk.define-contract Declare a service contract
// An identity function that exists for typing and discoverability, like
// `defineServerPane`: the literal types of the methods are preserved.
/** @public Contract for user panes. */
export function defineContract<const C extends ServiceContract>(contract: C): C {
  return contract;
}

// @unit sdk.contract-compatible Decide whether a provider's contract satisfies a consumer's
// Same major, and the provider's minor is at least the minor the
// consumer was built against.
export function contractCompatible(
  provided: ServiceContract["version"],
  wanted: ServiceContract["version"],
): boolean {
  return provided.major === wanted.major && provided.minor >= wanted.minor;
}
