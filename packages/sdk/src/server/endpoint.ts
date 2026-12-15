import { PaneAdeError } from "@pane-ade/core";
import type { Schema, ServiceContract } from "../shared/contract.ts";

/*
 * NOTE: What a contract needs from whoever serves it, and what a consumer needs from
 * whoever it calls. The same two shapes cover an in-process implementation, a
 * child process, and the test harness, which is what lets a user pane stand
 * in for a built-in.
 */

export interface ServiceEndpoint {
  call(method: string, params: readonly unknown[], signal?: AbortSignal): Promise<unknown>;
  subscribe(event: string, handler: (payload: unknown) => void): () => void;
  /**
   * Runs when the stream behind this endpoint lost events: the provider
   * restarted, or a slow subscriber overflowed its buffer. Consumers refetch.
   */
  onResync?(handler: () => void): () => void;
}

function parse<T>(schema: Schema<T>, raw: unknown, what: string): T {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new PaneAdeError(`${what} does not match its contract`, "CONTRACT_MISMATCH");
  return result.data;
}

// @unit sdk.local-endpoint Serve an in-process implementation through its contract
// Validates arguments before the call and the result after it, so a
// provider that drifts from its contract fails in tests, not in a child
// process in production.
export function localEndpoint(contract: ServiceContract, implementation: object): ServiceEndpoint {
  return {
    async call(method, params, signal) {
      const definition = contract.methods[method];
      if (!definition) {
        throw new PaneAdeError(
          `${contract.id} has no method "${method}"`,
          "CONTRACT_UNKNOWN_METHOD",
        );
      }
      const args = parse(definition.params, params, `${contract.id}.${method} params`);
      const fn = Reflect.get(implementation, method);
      if (typeof fn !== "function") {
        throw new PaneAdeError(
          `${contract.id} does not implement "${method}"`,
          "CONTRACT_UNIMPLEMENTED",
        );
      }
      const callArgs = definition.cancellable && signal ? [...args, signal] : [...args];
      const result: unknown = await Reflect.apply(fn, implementation, callArgs);
      return parse(
        definition.result,
        result === undefined ? null : result,
        `${contract.id}.${method} result`,
      );
    },
    subscribe(event, handler) {
      const definition = contract.events?.[event];
      if (!definition) {
        throw new PaneAdeError(`${contract.id} has no event "${event}"`, "CONTRACT_UNKNOWN_EVENT");
      }
      const fn = Reflect.get(implementation, definition.subscribe);
      if (typeof fn !== "function") {
        throw new PaneAdeError(
          `${contract.id} does not implement "${definition.subscribe}"`,
          "CONTRACT_UNIMPLEMENTED",
        );
      }
      const off: unknown = Reflect.apply(fn, implementation, [
        (payload: unknown) =>
          handler(parse(definition.payload, payload, `${contract.id}.${event} payload`)),
      ]);
      return typeof off === "function"
        ? () => void Reflect.apply(off, implementation, [])
        : () => {};
    },
    // A client for a service served elsewhere carries its own resync signal; pass it on.
    onResync(handler) {
      const fn = Reflect.get(implementation, "onResync");
      if (typeof fn !== "function") return () => {};
      const off: unknown = Reflect.apply(fn, implementation, [handler]);
      return typeof off === "function"
        ? () => void Reflect.apply(off, implementation, [])
        : () => {};
    },
  };
}

// @unit sdk.remote-service Build a typed client for a service served elsewhere
// Methods become calls with positional arguments; each event's
// subscribe method becomes a subscription. A trailing `AbortSignal` becomes
// a cancel request. Every method is async, so a contract meant to cross a
// process boundary cannot declare a sync method.
export function remoteService<T>(contract: ServiceContract, endpoint: ServiceEndpoint): T {
  const subscribeNames = new Map(
    Object.entries(contract.events ?? {}).map(([event, definition]) => [
      definition.subscribe,
      event,
    ]),
  );
  // rules: TS-04 exception — a Proxy synthesizes the contract's methods and event subscribers at runtime, so only the contract (not a value) knows the shape of `T`; remove when ServiceContract carries method signatures TypeScript can derive `T` from.
  return new Proxy(
    {},
    {
      get(_target, name) {
        if (typeof name !== "string" || name === "then") return undefined;
        if (name === "onResync") {
          return (handler: () => void) => endpoint.onResync?.(handler) ?? (() => {});
        }
        const event = subscribeNames.get(name);
        if (event !== undefined) {
          return (handler: (payload: unknown) => void) => endpoint.subscribe(event, handler);
        }
        if (name in contract.methods) {
          return (...args: unknown[]) => {
            // NOTE: An omitted optional argument is `undefined`, which JSON would turn into null.
            while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
            // NOTE: A signal cannot cross the wire; it becomes a cancel request instead.
            const last = args[args.length - 1];
            const signal = last instanceof AbortSignal ? last : undefined;
            if (signal !== undefined) args.pop();
            return endpoint.call(name, args, signal);
          };
        }
        return undefined;
      },
    },
  ) as T;
}

// @unit sdk.serializing-endpoint Wrap an endpoint so everything crosses it as JSON
// The in-process test harness: arguments, results and event payloads
// take a JSON round trip, so a contract that only works with live objects,
// functions or `undefined` holes fails here as it would over stdio.
/** @public Test harness for providers. */
export function serializingEndpoint(inner: ServiceEndpoint): ServiceEndpoint {
  const roundTrip = (value: unknown): unknown =>
    value === undefined ? null : JSON.parse(JSON.stringify(value));
  return {
    async call(method, params, signal) {
      const roundTripped = roundTrip(params);
      if (!Array.isArray(roundTripped)) {
        throw new PaneAdeError(`${method} params are not a list`, "CONTRACT_MISMATCH");
      }
      const result = await inner.call(method, roundTripped, signal);
      return roundTrip(result);
    },
    subscribe: (event, handler) => inner.subscribe(event, (payload) => handler(roundTrip(payload))),
  };
}

// @unit sdk.on-service-resync Hear that a service's stream lost events
// A service served by a child process reports a provider restart or a
// subscriber overflow here, so the consumer refetches instead of trusting a
// stream with a hole in it. An in-process service never resyncs: the handler
// is simply never called.
/** @public Contract for panes that consume a service. */
export function onServiceResync(service: object, handler: () => void): () => void {
  const subscribe = Reflect.get(service, "onResync");
  if (typeof subscribe !== "function") return () => {};
  const off: unknown = Reflect.apply(subscribe, service, [handler]);
  return typeof off === "function" ? () => void Reflect.apply(off, service, []) : () => {};
}
