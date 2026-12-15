/** @public The host a pane process runs on itself, for what must stay in the process (a terminal's PTY). */
export { createLocalHost } from "@pane-ade/core/local-host";
/**
 * @public Contract for user panes: the host's zod, so a pane validates the `unknown` params of
 * its methods with a schema (TS-39) without installing zod or bundling a second copy.
 */
export { z } from "zod";
export { DisposableStore } from "../shared/disposal.ts";
export {
  bunCommandRunner,
  type CommandRunner,
  type CommandSpawnOptions,
} from "./command.ts";
/** @public Contract for user panes and the conformance harness. */
export {
  type ConformanceCheck,
  type ConformanceResult,
  type ConformanceSuite,
  runConformance,
} from "./conformance.ts";
/** @public Endpoints and the serializing test harness. */
export {
  localEndpoint,
  onServiceResync,
  remoteService,
  type ServiceEndpoint,
  serializingEndpoint,
} from "./endpoint.ts";
export type {
  ConfigSchema,
  PanePublisher,
  ServerManifest,
  ServerMigration,
  ServerRoute,
  ServerRouteContext,
} from "./manifest.ts";
/** @public Contract for user panes. */
export {
  defineServerPane,
  INVALID_PARAMS_CODE,
  invalidParams,
  method,
  type PaneHostContext,
  type PaneHttpRequest,
  type PaneHttpResponse,
  type PaneLogFields,
  type PaneMethod,
  provideService,
  type ServerPaneDefinition,
  type ServiceProvision,
} from "./pane.ts";
export { createPaneHosts } from "./pane-hosts.ts";
export { t } from "./router.ts";
export type {
  PaneRuntime,
  PaneRuntimeStartOptions,
  PaneRuntimeStartResult,
} from "./runtime.ts";
/** @public Contract for user panes. */
export {
  planServices,
  type ServiceConsumer,
  ServiceRegistry,
  ServiceUnavailableError,
} from "./services.ts";
