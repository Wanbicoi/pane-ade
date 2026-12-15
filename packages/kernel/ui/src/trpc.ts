import type { ColorSchemeMode, FloatSurface, LayoutNode, Pane, Workspace } from "@pane-ade/core";
import type {
  DockSetCollapsedParams,
  DockSetSizeParams,
  DoctorReport,
  EvalResult,
  FileWatchParams,
  FloatRaiseParams,
  FloatSetGeometryParams,
  MobileUpdateParams,
  PaneAddTabParams,
  PaneCloseAllParams,
  PaneCloseParams,
  PaneCreateParams,
  PaneIdParams,
  PaneListParams,
  PaneMoveParams,
  PaneMoveTabParams,
  PaneMoveToDockParams,
  PaneMoveToFloatParams,
  PaneMoveToWorkspaceParams,
  PaneRenameLayoutTabParams,
  PaneRenameParams,
  PaneRenameTabParams,
  PaneSetStackHeaderParams,
  PaneSplitParams,
  PaneUpdateParams,
  PaneViewState,
  ServerInfo,
  SurfaceGetParams,
  SurfaceSetParams,
  WorkspaceCreateParams,
  WorkspaceIdParams,
  WorkspaceListDirsParams,
  WorkspaceRecentParams,
  WorkspaceRenameParams,
  WorkspaceSetIconParams,
} from "@pane-ade/protocol";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import { activeClient } from "./active.ts";
import { type NotificationSeverity, reportError } from "./notifications.ts";

/*
 * Query procedures owned by the kernel: path, input, and output per
 * procedure. Inputs come from the `@pane-ade/protocol` schemas the server
 * validates against, so a wrong path or a wrong input shape fails at compile
 * time. Each pane contributes its own slice by augmenting these interfaces
 * (`declare module "@pane-ade/ui"` in the owning pane client), which keeps
 * pane vocabulary out of the kernel and drops the slice automatically when
 * the pane is deleted. Pane outputs stay `unknown`: each caller parses
 * its own response with its pane-owned schema, exactly as it did before
 * the cutover.
 */
export interface TrpcQueries {
  "pane.list": { input: PaneListParams; output: Pane[] };
  "surface.get": { input: SurfaceGetParams; output: { root: LayoutNode | null } };
  "workspace.list": { input: undefined; output: Workspace[] };
  "workspace.recent": { input: WorkspaceRecentParams; output: string[] };
  "workspace.listDirs": { input: WorkspaceListDirsParams; output: string[] };
  "doctor.report": { input: undefined; output: DoctorReport };
  "server.info": { input: undefined; output: ServerInfo };
}

export interface TrpcMutations {
  "pane.create": { input: PaneCreateParams; output: Pane };
  "pane.update": { input: PaneUpdateParams; output: Pane | null };
  "pane.close": { input: PaneCloseParams; output: boolean };
  "pane.closeAll": { input: PaneCloseAllParams; output: number };
  "pane.split": { input: PaneSplitParams; output: Pane | null };
  "pane.move": { input: PaneMoveParams; output: boolean };
  "pane.moveToDock": { input: PaneMoveToDockParams; output: boolean };
  "pane.moveToFloat": { input: PaneMoveToFloatParams; output: boolean };
  "pane.moveToWorkspace": { input: PaneMoveToWorkspaceParams; output: boolean };
  "pane.addTab": { input: PaneAddTabParams; output: Pane | null };
  "pane.activate": { input: PaneIdParams; output: boolean };
  "pane.moveTab": { input: PaneMoveTabParams; output: boolean };
  "pane.setStackHeader": { input: PaneSetStackHeaderParams; output: boolean };
  "pane.rename": { input: PaneRenameParams; output: boolean };
  "pane.renameTab": { input: PaneRenameTabParams; output: boolean };
  "pane.renameLayoutTab": { input: PaneRenameLayoutTabParams; output: boolean };
  "pane.unnest": { input: PaneIdParams; output: boolean };
  "pane.setView": { input: PaneViewState; output: undefined };
  "file.watch": { input: FileWatchParams; output: undefined };
  "dock.reset": { input: undefined; output: undefined };
  "dock.setSize": { input: DockSetSizeParams; output: boolean };
  "dock.setCollapsed": { input: DockSetCollapsedParams; output: boolean };
  "dock.toggleCollapse": { input: undefined; output: boolean };
  "float.setGeometry": { input: FloatSetGeometryParams; output: FloatSurface };
  "float.raise": { input: FloatRaiseParams; output: FloatSurface };
  "float.closeAll": { input: undefined; output: number };
  "ui.setColorScheme": {
    input: { mode: ColorSchemeMode };
    output: undefined;
  };
  "surface.set": { input: SurfaceSetParams; output: undefined };
  "layout.reset": { input: WorkspaceIdParams; output: undefined };
  "mobile.update": { input: MobileUpdateParams; output: undefined };
  "workspace.rename": { input: WorkspaceRenameParams; output: Workspace };
  "workspace.setIcon": { input: WorkspaceSetIconParams; output: Workspace };
  "workspace.create": { input: WorkspaceCreateParams; output: Workspace };
  "workspace.activate": { input: WorkspaceIdParams; output: undefined };
  "workspace.remove": { input: WorkspaceIdParams; output: undefined };
  "eval.result": { input: EvalResult; output: undefined };
}

/*
 * The tRPC seam one client runtime owns. Pane code keeps calling the free
 * functions below; they resolve the active runtime's client instead of a
 * module-level singleton.
 */
export interface TrpcClient {
  query<P extends keyof TrpcQueries>(
    path: P,
    input?: TrpcQueries[P]["input"],
    options?: { signal?: AbortSignal },
  ): Promise<TrpcQueries[P]["output"]>;
  mutate<P extends keyof TrpcMutations>(
    path: P,
    input?: TrpcMutations[P]["input"],
  ): Promise<TrpcMutations[P]["output"]>;
  send<P extends keyof TrpcMutations>(
    path: P,
    input?: TrpcMutations[P]["input"],
    options?: TrpcSendOptions,
  ): void;
  notify<P extends keyof TrpcMutations>(path: P, input?: TrpcMutations[P]["input"]): void;
}

// TODO: remove this note once a human confirms the toast layer replaces the
// old broadcast error message; `trpcSend` now reports through `reportError`.
// @unit ui.create-trpc-client Create the typed query, mutate and notify client over HTTP
export function createTrpcClient(options: { url?: string } = {}): TrpcClient {
  const client = createTRPCUntypedClient({
    links: [httpBatchLink({ url: options.url ?? "/trpc", transformer: superjson })],
  });

  return {
    async query(path, input, queryOptions) {
      // rules: TS-04 exception — the untyped client returns `unknown` and pane procedures add no runtime schema; remove when every procedure carries an output parser.
      return (await client.query(path, input, queryOptions)) as TrpcQueries[typeof path]["output"];
    },

    async mutate(path, input) {
      // rules: TS-04 exception — see `query`; remove when every procedure carries an output parser.
      return (await client.mutation(path, input)) as TrpcMutations[typeof path]["output"];
    },

    send(path, input, sendOptions) {
      client.mutation(path, input).catch((error: unknown) => {
        reportError(error, { source: `trpc.${path}`, ...sendOptions });
      });
    },

    notify(path, input) {
      client.mutation(path, input).catch(() => undefined);
    },
  };
}

// @unit ui.trpc-query Call a tRPC query procedure on the active client runtime
export function trpcQuery<P extends keyof TrpcQueries>(
  path: P,
  input?: TrpcQueries[P]["input"],
  options?: { signal?: AbortSignal },
): Promise<TrpcQueries[P]["output"]> {
  return activeClient().trpc.query(path, input, options);
}

// @unit ui.trpc-mutate Call a tRPC mutation procedure on the active client runtime
export function trpcMutate<P extends keyof TrpcMutations>(
  path: P,
  input?: TrpcMutations[P]["input"],
): Promise<TrpcMutations[P]["output"]> {
  return activeClient().trpc.mutate(path, input);
}

export interface TrpcSendOptions {
  readonly severity?: NotificationSeverity;
  readonly key?: string;
}

// @unit ui.trpc-send Fire a tRPC mutation on the active client runtime and report failures
// Call sites that do not need the result still get the error, which
// replaces the old broadcast-to-everyone error message. Background actions
// pass a warning severity and a stable key so they coalesce.
export function trpcSend<P extends keyof TrpcMutations>(
  path: P,
  input?: TrpcMutations[P]["input"],
  options?: TrpcSendOptions,
): void {
  activeClient().trpc.send(path, input, options);
}

// @unit ui.trpc-notify Fire a best-effort tRPC mutation on the active client runtime
export function trpcNotify<P extends keyof TrpcMutations>(
  path: P,
  input?: TrpcMutations[P]["input"],
): void {
  activeClient().trpc.notify(path, input);
}
