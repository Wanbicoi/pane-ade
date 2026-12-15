import type { Storage } from "@pane-ade/core";
import type { AnyRouter } from "@trpc/server";
import type { PaneManifest } from "../shared/manifest.ts";
import type { ServiceKey } from "../shared/service-key.ts";
import type { PaneRuntime } from "./runtime.ts";
import type { ServiceAccess, ServiceDeclaration } from "./services.ts";

// @unit sdk.server-migration One durable schema step a pane contributes
// Structural mirror of the database migrator's shape so the SDK
// stays free of `@pane-ade/db`; the concrete `Migration` type satisfies it.
export interface ServerMigration {
  up(db: unknown): Promise<void>;
  down?(db: unknown): Promise<void>;
}

export interface ServerContext {
  storage: Storage;
  onPaneClose(handler: (paneId: string) => void | Promise<void>): void;
  onDispose(disposable: () => void | Promise<void>): void;
}

// @unit sdk.service-context What a manifest's `services` hook may use to build its services
// `db` is the kernel handle for now; it goes away once each pane
// owns its storage. `section` reads live config at call time so a service
// built once still sees edits.
export interface ServiceContext {
  db: unknown;
  section<T>(id: string): T | undefined;
  provide<T>(key: ServiceKey<T>, implementation: T): void;
  services: ServiceAccess;
  onDispose(disposable: () => void | Promise<void>): void;
}

export interface PanePublisher {
  wire(emit: (method: string, params: unknown) => void): () => void;
}

export interface ServerRouteContext {
  request: Request;
}

export interface ServerRoute {
  resource: string;
  handle(context: ServerRouteContext): Response | Promise<Response>;
}

// @unit sdk.config-schema Structural schema accepted by a server manifest config section
// Structural, not zod: any `safeParse` implementation satisfies it,
// so a pane keeps its choice of schema library.
export interface ConfigSchema {
  safeParse(raw: unknown): { success: true; data: unknown } | { success: false };
}

export interface ServerManifest<Deps = unknown> extends PaneManifest, ServiceDeclaration {
  /**
   * Builds and publishes this pane's services, after the providers it
   * declared have built theirs. Runs before `activate` and every hook below.
   */
  services?(ctx: ServiceContext): void | Promise<void>;
  /**
   * Run this pane's services in a child process instead of building them in
   * the kernel. `child` names the program's `defineServerPane` module for it
   * (the program starts it as `<self> child <id>`); that module provides every
   * key in `provides`. Mutually exclusive with `services`. `runsProgram` gives the child
   * `PANE_ADE_SELF`, the command that starts the program, for a pane that starts its other
   * commands.
   */
  process?: { child: string; runsProgram?: true };
  /** The schema of this pane's config section, keyed by the manifest id. It supplies the section's default too. */
  config?: ConfigSchema;
  migrations?: Readonly<Record<string, ServerMigration>>;
  // NOTE: Method syntax keeps `Deps` bivariant, so a pane manifest typed for its
  // own deps fits the composed registry without a cast.
  router?(deps: Deps, services: ServiceAccess): AnyRouter;
  routes?(deps: Deps, services: ServiceAccess): readonly ServerRoute[];
  publishers?(deps: Deps, services: ServiceAccess): readonly PanePublisher[];
  paneRuntimes?(deps: Deps, services: ServiceAccess): readonly PaneRuntime[];
  onPaneClose?(
    deps: Deps,
    services: ServiceAccess,
  ): readonly ((paneId: string) => void | Promise<void>)[];
  activate?(ctx: ServerContext): void | Promise<void>;
  dispose?(): void | Promise<void>;
}
