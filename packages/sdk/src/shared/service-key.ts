import type { ServiceContract } from "./contract.ts";

/*
 * NOTE: A typed key for a service one pane publishes and another consumes. It
 * lives in the shared entry because a pane's contract exports its key, and
 * contracts must load in the browser too.
 */

/** @public Contract for user panes. */
export interface ServiceKey<T> {
  readonly id: string;
  /** Wire shape of the service. Required for a service a child process can provide or call. */
  readonly contract?: ServiceContract;
  /** NOTE: Phantom field that carries `T`; never set at runtime. */
  readonly __service?: T;
}

export type ServiceOf<K> = K extends ServiceKey<infer T> ? T : never;

// @unit sdk.service-key Declare a typed service key
// An identity-style constructor that exists to carry the contract
// type `T` on a plain, serializable id.
export function serviceKey<T>(
  id: string,
  options: { contract?: ServiceContract } = {},
): ServiceKey<T> {
  return {
    id,
    ...(options.contract === undefined ? {} : { contract: options.contract }),
  };
}
