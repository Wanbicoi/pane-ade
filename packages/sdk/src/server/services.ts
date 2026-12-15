import { PaneAdeError } from "@pane-ade/core";
import type { ServiceKey } from "../shared/service-key.ts";
import { localEndpoint, type ServiceEndpoint } from "./endpoint.ts";

/*
 * The service seam between panes. A provider publishes one implementation
 * per `ServiceKey`; a consumer reaches it through a registry scoped to the
 * keys its manifest declared. The key carries the contract type, so a lookup
 * is typed without the consumer importing the provider's package.
 */

/** @public Contract for user panes. */
export class ServiceUnavailableError extends PaneAdeError {
  constructor(readonly serviceId: string) {
    super(`service "${serviceId}" is not available`, "SERVICE_UNAVAILABLE");
    this.name = "ServiceUnavailableError";
  }
}

export interface ServiceDeclaration {
  readonly provides?: readonly ServiceKey<unknown>[];
  readonly requires?: readonly ServiceKey<unknown>[];
}

/**
 * NOTE: One life of a pane process that calls services, as the kernel sees its caller. A
 * crash or a restart ends a life and the next one is a new consumer, so what a
 * service held for the old life can be let go.
 */
export interface ServiceConsumer {
  readonly id: string;
  onEnd(handler: () => void): () => void;
}

const SERVER_CONSUMER: ServiceConsumer = { id: "server", onEnd: () => () => {} };

export interface ServiceAccess {
  require<T>(key: ServiceKey<T>): T;
}

// @unit sdk.service-registry Hold the live service implementations by key
// `scope` hands each manifest a view that refuses any key it did not
// declare in `requires`, so declarations cannot drift from use.
export class ServiceRegistry {
  private readonly services = new Map<string, unknown>();
  private readonly keys = new Map<string, ServiceKey<unknown>>();
  private readonly scoped = new Map<string, (consumer: ServiceConsumer) => unknown>();
  private readonly perConsumer = new WeakMap<ServiceConsumer, Map<string, unknown>>();

  /**
   * Publishes a service that holds state for its caller: each pane process that calls it
   * gets its own implementation, told when that process ends. In-process code shares
   * one that never ends.
   */
  provideScoped<T>(key: ServiceKey<T>, make: (consumer: ServiceConsumer) => T): void {
    this.provide(key, make(SERVER_CONSUMER));
    this.scoped.set(key.id, make);
  }

  provide<T>(key: ServiceKey<T>, implementation: T): void {
    if (this.services.has(key.id)) {
      throw new PaneAdeError(`service "${key.id}" is already provided`, "SERVICE_ALREADY_PROVIDED");
    }
    this.services.set(key.id, implementation);
    this.keys.set(key.id, key);
  }

  has(key: ServiceKey<unknown>): boolean {
    return this.services.has(key.id);
  }

  get<T>(key: ServiceKey<T>): T | undefined {
    return this.lookup(key);
  }

  require<T>(key: ServiceKey<T>): T {
    const implementation = this.lookup(key);
    if (implementation === undefined) throw new ServiceUnavailableError(key.id);
    return implementation;
  }

  /*
   * NOTE: The map holds one implementation per id, and `ServiceKey`'s `__service`
   * field is a phantom type erased at runtime, so a typed lookup has to assert
   * the key's type. One place holds the assertion.
   */
  private lookup<T>(key: ServiceKey<T>): T | undefined {
    // rules: TS-04 exception — a heterogeneous map keyed by id cannot carry each entry's phantom `ServiceKey.__service` type; remove when ServiceRegistry stores a typed wrapper per key instead of `unknown`.
    return this.services.get(key.id) as T | undefined;
  }

  /**
   * The service as a contract endpoint, or `undefined` when it has no provider or no
   * contract. A scoped service answers `consumer` with that consumer's own implementation.
   */
  endpoint(id: string, consumer?: ServiceConsumer): ServiceEndpoint | undefined {
    const key = this.keys.get(id);
    const implementation = this.implementationFor(id, consumer);
    if (!key?.contract || implementation === undefined) return undefined;
    if (
      implementation === null ||
      (typeof implementation !== "object" && typeof implementation !== "function")
    ) {
      return undefined;
    }
    return localEndpoint(key.contract, implementation);
  }

  private implementationFor(id: string, consumer: ServiceConsumer | undefined): unknown {
    const make = this.scoped.get(id);
    if (!make || !consumer) return this.services.get(id);
    let made = this.perConsumer.get(consumer);
    if (!made) {
      made = new Map();
      this.perConsumer.set(consumer, made);
    }
    if (!made.has(id)) made.set(id, make(consumer));
    return made.get(id);
  }

  /** A view for one manifest. Undeclared keys throw, even when a provider exists. */
  scope(owner: string, declaration: ServiceDeclaration): ServiceAccess {
    const required = new Set((declaration.requires ?? []).map((key) => key.id));
    // A pane may always read the services it provides itself.
    const own = new Set((declaration.provides ?? []).map((key) => key.id));
    const check = (key: ServiceKey<unknown>): void => {
      if (required.has(key.id) || own.has(key.id)) return;
      throw new PaneAdeError(
        `pane "${owner}" used service "${key.id}" without declaring it`,
        "SERVICE_UNDECLARED",
      );
    };
    return {
      require: (key) => {
        check(key);
        return this.require(key);
      },
    };
  }
}

interface ServicePlanInput extends ServiceDeclaration {
  readonly id: string;
}

interface ServicePlan {
  /** Manifest ids in activation order: every provider precedes its consumers. */
  readonly order: readonly string[];
  readonly failed: ReadonlyMap<string, string>;
}

// @unit sdk.plan-services Order manifests by their service dependencies
// Providers precede consumers. A manifest whose `requires` has no
// provider, or whose provider failed, is marked failed rather than aborting
// the plan. Two providers of one key and
// a dependency cycle are programmer errors and throw.
export function planServices(
  manifests: readonly ServicePlanInput[],
  external: readonly string[] = [],
): ServicePlan {
  const providerOf = new Map<string, string>();
  for (const manifest of manifests) {
    for (const key of manifest.provides ?? []) {
      const existing = providerOf.get(key.id);
      if (existing !== undefined && existing !== manifest.id) {
        throw new PaneAdeError(
          `service "${key.id}" is provided by both "${existing}" and "${manifest.id}"`,
          "SERVICE_DUPLICATE_PROVIDER",
        );
      }
      providerOf.set(key.id, manifest.id);
    }
  }

  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const edges = (manifest: ServicePlanInput): string[] => {
    const providers = (manifest.requires ?? []).flatMap((key) => {
      const provider = providerOf.get(key.id);
      return provider !== undefined && provider !== manifest.id ? [provider] : [];
    });
    return [...new Set(providers)];
  };

  const order: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string, trail: readonly string[]): void => {
    const seen = state.get(id);
    if (seen === "done") return;
    if (seen === "visiting") {
      throw new PaneAdeError(
        `service dependency cycle: ${[...trail, id].join(" -> ")}`,
        "SERVICE_DEPENDENCY_CYCLE",
      );
    }
    state.set(id, "visiting");
    const manifest = byId.get(id);
    if (manifest) for (const dependency of edges(manifest)) visit(dependency, [...trail, id]);
    state.set(id, "done");
    order.push(id);
  };
  for (const manifest of manifests) visit(manifest.id, []);

  const failed = new Map<string, string>();
  for (const id of order) {
    const manifest = byId.get(id);
    if (!manifest) continue;
    for (const key of manifest.requires ?? []) {
      if (external.includes(key.id)) continue;
      const provider = providerOf.get(key.id);
      if (provider === undefined) {
        failed.set(id, `requires "${key.id}", which no pane provides`);
        break;
      }
      if (failed.has(provider)) {
        failed.set(id, `requires "${key.id}", but "${provider}" failed`);
        break;
      }
    }
  }
  return { order, failed };
}
