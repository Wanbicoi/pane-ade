import {
  createRemoteHost,
  type Host,
  type HostCall,
  type HostEvent,
  type HostLink,
  type HostReply,
  hostCallSchema,
  hostEventSchema,
  hostReplySchema,
  type Workspace,
} from "@pane-ade/core";
import { workspaceSchema } from "@pane-ade/core/schema";
import { z } from "zod";
import { defineContract } from "./contract.ts";
import { serviceKey } from "./service-key.ts";

/*
 * NOTE: The kernel as a service provider. Workspaces and pane runtimes are kernel
 * vocabulary, so their contract lives here instead of in a pane. A pane
 * reaches them like any other service: it declares `requires: [KERNEL]` and asks
 * for the key, and a pane running in a child process does so over the same
 * channel.
 */

/*
 * NOTE: What a caller asks a pane runtime for is the runtime's own vocabulary, so the
 * kernel carries the record without reading it, as it does `info` and `replay`.
 */
const paneStartOptionsSchema = z.record(z.string(), z.unknown());

/** @public What a caller asks a pane runtime for when starting it; only that runtime reads it. */
export type PaneStartOptions = z.infer<typeof paneStartOptionsSchema>;

/*
 * Where the caller is working, which the kernel does read: a pane on a surface that is not a
 * workspace's (a dock side) belongs to no workspace, so it starts in the workspace its caller
 * works in. A pane of a workspace surface ignores it.
 */
const paneContextSchema = z.object({ workspaceId: z.string().optional() });

/** @public The workspace a caller works in, for the panes on a non-workspace surface. */
export type PaneContext = z.infer<typeof paneContextSchema>;

/*
 * A pane runtime's result is pane-owned detail: the kernel carries `info`
 * and `replay` without interpreting them, so the wire schema keeps them opaque
 * but the envelope is typed. Absence is `undefined` in process; a result that
 * crosses a process boundary is `null`, because JSON has no `undefined`.
 */
const paneStartResultSchema = z.object({
  started: z.boolean(),
  info: z.unknown(),
  replay: z.unknown().optional(),
});

const paneRestartResultSchema = z.object({
  info: z.unknown(),
});

/** @public What `startPane` answers: whether the runtime started the pane, plus its detail. */
export type PaneStartResult = z.infer<typeof paneStartResultSchema>;
/** @public What `restartPane` answers: the restarted runtime's detail. */
export type PaneRestartResult = z.infer<typeof paneRestartResultSchema>;

/** @public Kernel capabilities a pane may call. */
export interface KernelService {
  listWorkspaces(): Promise<readonly Workspace[]>;
  getWorkspace(workspaceId: string): Promise<Workspace | null>;
  resolveInWorkspace(workspaceId: string, path: string): Promise<string>;
  /**
   * NOTE: One operation on a host: a file read, a listing, a command. A pane process cannot
   * hold a host, so it asks the kernel by the host's name; `kernelHost` wraps this in a
   * `Host`. A failure is a reply carrying the Node `code`, not a throw.
   */
  hostCall(hostId: string, call: HostCall): Promise<HostReply>;
  /**
   * What the processes started through `hostCall` do: their output and their end. Every
   * subscriber hears every process; the id a caller chose for its own is how it picks
   * its own out. Returns the function that stops listening.
   */
  onHostEvent(handler: (event: HostEvent) => void): () => void;
  createWorkspace(path: string, host?: string): Promise<Workspace>;
  removeWorkspace(workspaceId: string): Promise<void>;
  activateWorkspace(workspaceId: string): Promise<void>;
  /**
   * Ask a pane's runtime to start it, under the workspace's lock. `undefined` when it has none.
   * A pane on a non-workspace surface starts in `context.workspaceId`, else in the active workspace.
   */
  startPane(
    paneId: string,
    options?: PaneStartOptions,
    context?: PaneContext,
  ): Promise<PaneStartResult | undefined>;
  /** Restart a pane's runtime, under the workspace's lock. `undefined` when it has none. */
  restartPane(paneId: string, context?: PaneContext): Promise<PaneRestartResult | undefined>;
}

/** The kernel service as it crosses a process boundary. Bump `minor` for additions, `major` for breaks. */
const KERNEL_CONTRACT = defineContract({
  id: "kernel",
  version: { major: 5, minor: 3 },
  events: {
    host: { subscribe: "onHostEvent", payload: hostEventSchema },
  },
  methods: {
    listWorkspaces: { params: z.tuple([]), result: z.array(workspaceSchema) },
    getWorkspace: { params: z.tuple([z.string()]), result: workspaceSchema.nullable() },
    resolveInWorkspace: {
      params: z.tuple([z.string(), z.string()]),
      result: z.string(),
    },
    hostCall: {
      params: z.tuple([z.string(), hostCallSchema]),
      result: hostReplySchema,
    },
    createWorkspace: {
      params: z.tuple([z.string(), z.string().optional()]),
      result: workspaceSchema,
    },
    removeWorkspace: { params: z.tuple([z.string()]), result: z.null() },
    activateWorkspace: { params: z.tuple([z.string()]), result: z.null() },
    startPane: {
      params: z.tuple([
        z.string(),
        paneStartOptionsSchema.optional(),
        paneContextSchema.optional(),
      ]),
      // `null` is the wire form of "no runtime"; in process the result is `undefined`.
      result: paneStartResultSchema.nullable(),
    },
    restartPane: {
      params: z.tuple([z.string(), paneContextSchema.optional()]),
      result: paneRestartResultSchema.nullable(),
    },
  },
});

/** @public The key a pane declares in `requires` to call the kernel. */
export const KERNEL = serviceKey<KernelService>("kernel", { contract: KERNEL_CONTRACT });

// @unit sdk.kernel-host Reach a host from a pane process
// A pane process holds no host of its own, so every operation is a `hostCall` to
// the kernel, which runs it on that machine. The result is the same `Host` an
// in-process pane gets from `workspaces.host`; a host that is not configured fails
// on the first call, with the kernel's reason.
/** @public For pane processes; an in-process pane asks the workspace lookup. */
export async function kernelHost(
  kernel: Pick<KernelService, "hostCall" | "onHostEvent">,
  hostId: string,
): Promise<Host> {
  const link: HostLink = {
    call: (call) => kernel.hostCall(hostId, call),
    onEvent: (handler) => kernel.onHostEvent(handler),
  };
  return createRemoteHost(hostId, link);
}
